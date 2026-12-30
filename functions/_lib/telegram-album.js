import {albumUploadGate,requiresTelegramUploadConsent,uploadConsentStatus} from "./telegram-upload-consent.js";
import {markedIntro,introExchangeEnabled,safeIntroDetails} from "./intro-exchange.js";
import {paidAccess} from "./paid-access.js";
import {extractTelegramProfileMedia,buildProtectedTelegramSend} from "./telegram-profile-media.js";
import {interactionOpenSql,unblockedPairSql} from "./member-blocking.js";

export const telegramAlbumEnabled=env=>env.TELEGRAM_PROFILE_ALBUM_ENABLED==="true"&&env.MEMBER_BLOCKING_GUARDS_REQUIRED==="true"&&Boolean(env.DB&&env.TELEGRAM_BOT_TOKEN);
const active=a=>a+".status='active' AND "+a+".adult_assurance_status='passed'";
const validScope=scope=>scope==="preview"||scope==="mutual";
const validId=id=>typeof id==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id);
const telegramId=id=>typeof id==="string"&&/^[1-9]\d{0,15}$/.test(id);
const change=r=>Number(r?.meta?.changes||0);
const unblocked=interactionOpenSql(true,"i.id")+" AND "+unblockedPairSql(true,"i.requester_id","i.recipient_id");
const scopes="((d.scope='preview' AND owner.id=i.requester_id AND viewer.id=i.recipient_id) OR "+
 "(d.scope='mutual' AND owner.id=i.recipient_id AND viewer.id=i.requester_id))";
const live="i.requester_approved_at IS NOT NULL AND julianday(i.expires_at)>julianday('now') AND "+unblocked+
 " AND "+active("owner")+" AND "+active("viewer")+" AND viewer.telegram_user_id=d.recipient_telegram_id"+
 " AND EXISTS(SELECT 1 FROM staged_website_notification_optins opt WHERE opt.member_id=viewer.id)"+
 " AND (d.scope<>'preview' OR EXISTS(SELECT 1 FROM member_profiles vp WHERE vp.member_id=viewer.id AND vp.permits_invites=1))";
const deliveryRelations=" JOIN introduction_requests i ON i.id=d.connection_id JOIN staged_website_connections w ON w.id=i.id"+
 " JOIN members owner ON owner.id=d.owner_id JOIN members viewer ON viewer.id=d.recipient_id";
const filesRelations=" JOIN telegram_profile_album_delivery_files df ON df.connection_id=d.connection_id AND df.scope=d.scope"+
 " JOIN telegram_profile_album_files f ON f.id=df.file_id AND f.share_nonce=df.share_nonce AND f.member_id=owner.id AND f.telegram_user_id=owner.telegram_user_id";

export function privateBotSender(message){
 if(message?.chat?.type!=="private"||message.from?.is_bot||!Number.isSafeInteger(message.from?.id)||message.from.id<=0||
  message.from.id!==message.chat.id||!Number.isSafeInteger(message.message_id)||message.message_id<=0)return null;
 return String(message.from.id);
}

export async function saveTelegramAlbumUpload(env,message){
 const sender=privateBotSender(message), file=extractTelegramProfileMedia(message);
 if(!telegramAlbumEnabled(env)||!sender||!file||message.forward_origin||message.forward_date||message.via_bot||message.sender_chat)return "unsupported";
 return storeAlbumFile(env,sender,message,file);
}

// The Bot API response is an outgoing message. Verify the destination separately
// from the incoming, user-signed bot message path.
export async function saveBotPortrait(env,owner,message){
 const sender=owner.telegram_user_id;
 if(!telegramAlbumEnabled(env)||message?.chat?.type!=="private"||String(message.chat.id)!==sender||!owner.id||!Number.isSafeInteger(message.message_id)||message.message_id<=0)return "unsupported";
 const photo=message.photo?.at(-1);
 if(!photo?.file_id||!photo.file_unique_id||!Number.isSafeInteger(photo.file_size)||photo.file_size<1||photo.file_size>8*1024*1024)return "unsupported";
 return storeAlbumFile(env,sender,message,{type:"photo",fileId:photo.file_id,uniqueId:photo.file_unique_id},owner.id);
}
const privateUpload="m.status IN ('active','pending') AND m.adult_assurance_status IN ('unverified','pending','passed') AND m.identity_status<>'rejected'";
async function storeAlbumFile(env,sender,message,file,ownerId=null){
 const db=env.DB,consent=requiresTelegramUploadConsent(env);
 if(consent){const status=await uploadConsentStatus(env,sender,ownerId,message.message_id);if(status!=="accepted")return status==="required"?"needs_agreement":status;}
 const r=await db.prepare("INSERT OR IGNORE INTO telegram_profile_album_files(id,member_id,telegram_user_id,telegram_message_id,file_id,file_unique_id,media_type)"+
  " SELECT ?,m.id,m.telegram_user_id,?,?,?,? FROM members m WHERE m.telegram_user_id=? AND "+privateUpload+
  " AND (? IS NULL OR m.id=?) AND ? > COALESCE((SELECT clear_through_message_id FROM telegram_profile_album_settings WHERE member_id=m.id),0)"+
  " AND (SELECT count(*) FROM telegram_profile_album_files t WHERE t.member_id=m.id AND t.media_type=?)<5"+(consent?" AND "+albumUploadGate("m","?"):""))
  .bind(crypto.randomUUID(),message.message_id,file.fileId,file.uniqueId,file.type,sender,ownerId,ownerId,message.message_id,file.type,...(consent?[message.message_id]:[])).run();
 if(change(r)===1)return "saved";
 const member=await db.prepare("SELECT id FROM members m WHERE m.telegram_user_id=? AND "+privateUpload).bind(sender).first();
 if(!member)return "unavailable";
 const previous=await db.prepare("SELECT 1 AS found FROM telegram_profile_album_files WHERE member_id=? AND file_unique_id=?").bind(member.id,file.uniqueId).first();
 return previous?"duplicate":"not_saved";
}

export async function telegramAlbumStatus(env,message){
 const sender=privateBotSender(message);
 if(!telegramAlbumEnabled(env)||!sender)return null;
 return env.DB.prepare("SELECT count(f.id) AS saved,count(f.share_nonce) AS shared FROM members m LEFT JOIN telegram_profile_album_files f ON f.member_id=m.id AND f.telegram_user_id=m.telegram_user_id WHERE m.telegram_user_id=? AND m.status<>'deleted' GROUP BY m.id")
  .bind(sender).first();
}

export async function changeTelegramAlbumPrivacy(env,message,action){
 const sender=privateBotSender(message);
 return applyAlbumPreference(env,sender,message?.message_id,action);
}
export async function applyAlbumPreference(env,sender,mid,action,ownerId=null){
 const db=env.DB;
 if(!telegramAlbumEnabled(env)||!sender||!["share","private","clear"].includes(action))return false;
 const clear=action==="clear"?mid:0, share=action==="share", nonce=crypto.randomUUID();
 // Only a newer privacy instruction wins, even when Telegram delivers updates out of order.
 const history=db.prepare("INSERT INTO telegram_profile_album_settings(member_id,privacy_nonce,privacy_message_id,clear_through_message_id)"+
  " SELECT m.id,?,?,? FROM members m WHERE telegram_user_id=? AND (? IS NULL OR m.id=?) AND "+(share?active("m"):"m.status<>'deleted'")+
  " ON CONFLICT(member_id) DO UPDATE SET privacy_nonce=excluded.privacy_nonce,privacy_message_id=excluded.privacy_message_id,clear_through_message_id=max(clear_through_message_id,excluded.clear_through_message_id) WHERE excluded.privacy_message_id>privacy_message_id")
  .bind(nonce,mid,clear,sender,ownerId,ownerId);
 // Changes to a file nonce revoke queued snapshots. New uploads stay private until shared explicitly.
 const files=db.prepare((clear?"DELETE FROM telegram_profile_album_files":"UPDATE telegram_profile_album_files SET share_nonce=?")+
  " WHERE telegram_user_id=? AND telegram_message_id"+(share||clear?"<=?":">0")+
  " AND member_id IN(SELECT s.member_id FROM telegram_profile_album_settings s JOIN members m ON m.id=s.member_id WHERE m.telegram_user_id=? AND s.privacy_nonce=?)")
  .bind(...(clear?[]:[share?nonce:null]),sender,...(share||clear?[mid]:[]),sender,nonce);
 const [updated]=await db.batch([history,files]);
 return change(updated)===1;
}

// Append the statement to the same database batch that creates the website request/acceptance.
// Scope determines both participants. The public request cannot supply chat or file IDs.
export function queueTelegramAlbum(env,{connectionId,scope,early=false}){
 if(!telegramAlbumEnabled(env)||!validId(connectionId)||!validScope(scope))return null;
 if(early&&!introExchangeEnabled(env))return null;
 const preview=scope==="preview";
 const owner=preview?"i.requester_id":"i.recipient_id",viewer=preview?"i.recipient_id":"i.requester_id";
 return env.DB.prepare("INSERT OR IGNORE INTO telegram_profile_album_deliveries(connection_id,scope,owner_id,recipient_id,recipient_telegram_id)"+
  " SELECT i.id,?,owner.id,viewer.id,viewer.telegram_user_id FROM introduction_requests i JOIN staged_website_connections w ON w.id=i.id"+
  " JOIN members owner ON owner.id="+owner+" JOIN members viewer ON viewer.id="+viewer+
  " WHERE i.id=? AND i.state=? AND i.requester_approved_at IS NOT NULL"+(preview?"":" AND i.recipient_approved_at IS NOT NULL")+(early?" AND "+markedIntro("i"):"")+
  " AND julianday(i.expires_at)>julianday('now') AND "+unblocked+" AND "+active("owner")+" AND "+active("viewer")+
  " AND EXISTS(SELECT 1 FROM staged_website_notification_optins opt WHERE opt.member_id=viewer.id)"+
  " AND viewer.telegram_user_id IS NOT NULL AND EXISTS(SELECT 1 FROM telegram_profile_album_files f WHERE f.member_id=owner.id"+
  " AND f.telegram_user_id=owner.telegram_user_id AND f.share_nonce IS NOT NULL)")
  .bind(scope,connectionId,preview?"requested":early?"both_accepted":"pending_payment");
}

export async function deliverTelegramAlbum(env,{connectionId,scope,early=false}){
 if(!telegramAlbumEnabled(env)||!validId(connectionId)||!validScope(scope))return {sent:0,state:"disabled"};
 if(early&&!introExchangeEnabled(env))return {sent:0,state:"disabled"};
 const db=env.DB, claim=crypto.randomUUID();
 const permitted=early?markedIntro("i")+" AND ((d.scope='preview' AND i.state IN ('requested','both_accepted','pending_payment')) OR (d.scope='mutual' AND i.state IN ('both_accepted','pending_payment') AND i.recipient_approved_at IS NOT NULL))":paidAccess+" AND i.recipient_approved_at IS NOT NULL"+(introExchangeEnabled(env)?" AND NOT "+markedIntro("i"):"");
 // Keep a consent snapshot pending while either side still needs to confirm.
 const unpaid=await db.prepare("SELECT 1 FROM introduction_requests i WHERE i.id=? AND i.state IN ('requested','pending_payment') AND julianday(i.expires_at)>julianday('now')").bind(connectionId).first();
 if(!early&&unpaid)return {sent:0,state:"awaiting_payment"};
 const result=await db.prepare("UPDATE telegram_profile_album_deliveries SET state='sending',claim_id=? WHERE connection_id=? AND scope=? AND state='pending'")
  .bind(claim,connectionId,scope).run();
 if(change(result)!==1)return {sent:0,state:"not_pending"};
 const finish=async(state,sent=0)=>{
  await db.prepare("UPDATE telegram_profile_album_deliveries SET state=? WHERE connection_id=? AND scope=? AND claim_id=? AND state='sending'").bind(state,connectionId,scope,claim).run();
  return {sent,state};
 };
 // Re-check permissions, linking, current scope/state, expiry, assurance and both directions of blocking immediately before sending.
 const {results:files}=await db.prepare("SELECT d.recipient_telegram_id AS chat_id,f.file_id AS telegram_file_id,f.media_type"+(early?",p.public_name AS name,p.age_years AS age,p.city,p.state_region AS region":"")+" FROM telegram_profile_album_deliveries d"+
  deliveryRelations+filesRelations+(early?" LEFT JOIN member_profiles p ON p.member_id=owner.id":"")+" WHERE d.connection_id=? AND d.scope=? AND d.state='sending' AND d.claim_id=? AND "+scopes+" AND "+live+" AND "+permitted+
  " ORDER BY f.telegram_message_id,f.id LIMIT 10").bind(connectionId,scope,claim).all();
 if(!files?.length||!telegramId(files[0].chat_id))return finish("revoked");
 const chat=files[0].chat_id;
 const single=buildProtectedTelegramSend(files[0],chat);
 const payload=files.length===1?single:{method:"sendMediaGroup",payload:{chat_id:chat,protect_content:true,
  media:files.map(f=>({type:f.media_type,media:f.telegram_file_id}))}};
 if(!payload)return finish("rejected");
 if(early){
  const {name,age,city,region}=safeIntroDetails(files[0]);
  const identity=[name,age].filter(Boolean).join(", ");
  const location=[city,region].filter(Boolean).join(", ");
  const caption=["Emorva introduction",identity,location,"Open Requests in Emorva to respond. Contact details are still private."].filter(Boolean).join("\n");
  // Plain text only. For albums caption the first attachment once.
  if(payload.method==="sendMediaGroup")payload.payload.media[0].caption=caption;
  else payload.payload.caption=caption;
 }
 let response, body;
 try{
  response=await fetch("https://api.telegram.org/bot"+env.TELEGRAM_BOT_TOKEN+"/"+payload.method,{
   method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(payload.payload),
   signal:AbortSignal.timeout(8000)
  });
  body=await response.json().catch(()=>null);
 }catch{return finish("unknown")}
 if(response.ok&&body?.ok===true)return finish("sent",files.length);
 // Telegram cannot confirm non-delivery after ambiguous timeout/5xx. Do not automatically resend private media.
 if(response.status>=500||!(body?.ok===false))return finish("unknown");
 return finish("rejected");
}
