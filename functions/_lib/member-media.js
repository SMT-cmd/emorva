import {ApiError} from "./auth.js";
import {interactionOpenSql,unblockedPairSql} from "./member-blocking.js";

export const acceptedMedia=new Map([["image/jpeg","photo"],["image/png","photo"],["image/webp","photo"],["video/mp4","video"],["video/webm","video"]]);
export const maxMediaBytes=15*1024*1024;
const maxUploadBytes=maxMediaBytes+50000;
const idPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

export function memberMediaEnabled(env){
 return env.MEMBER_MEDIA_ENABLED==="true" && env.MEMBER_BLOCKING_GUARDS_REQUIRED==="true" &&
  env.OPERATIONS_ROLES_ENABLED==="true" && env.MEDIA_MODERATION_ENABLED==="true" &&
  env.MEDIA_MODERATION_PLAYBACK_ENABLED==="true" && !!env.PROFILE_MEDIA &&
  typeof env.PROFILE_MEDIA_SCANNER?.fetch==="function";
}

export function mediaWithdrawalEnabled(env){
 return env.MEMBER_MEDIA_WITHDRAWAL_ENABLED==="true";
}

export async function withdrawWebsiteMedia(env,memberId,id){
 if(!validMediaId(id))throw new ApiError(400,"Choose a valid media item.");
 const predicate="id=? AND member_id=? AND storage_key=member_id||'/'||id AND telegram_file_id IS NULL";
 const [updated]=await env.DB.batch([
  env.DB.prepare("UPDATE profile_media SET withdrawn_at=datetime('now'),audience='hidden',moderation_status='rejected' WHERE "+predicate+" AND withdrawn_at IS NULL")
   .bind(id,memberId),
  env.DB.prepare(`UPDATE staged_telegram_media_grants SET revoked_at=datetime('now')
   WHERE media_id=? AND revoked_at IS NULL AND EXISTS(SELECT 1 FROM profile_media WHERE ${predicate} AND withdrawn_at IS NOT NULL)`)
   .bind(id,id,memberId),
 ]);
 if(updated?.meta?.changes!==1){
  const prior=await env.DB.prepare("SELECT 1 AS withdrawn FROM profile_media WHERE "+predicate+" AND withdrawn_at IS NOT NULL").bind(id,memberId).first();
  if(!prior)throw new ApiError(404,"This media item isn’t available.");
 }
 return {withdrawn:true};
}

function formatMatches(type,bytes){
 const prefix=(offset,signature)=>signature.every((value,index)=>bytes[offset+index]===value);
 const tag=(offset,value)=>String.fromCharCode(...bytes.slice(offset,offset+value.length))===value;
 switch(type){
  case "image/png": return prefix(0,[137,80,78,71,13,10,26,10]);
  case "image/jpeg": return prefix(0,[255,216,255]);
  case "image/webp": return tag(0,"RIFF")&&tag(8,"WEBP");
  case "video/mp4": return tag(4,"ftyp")&&bytes.length>=12;
  case "video/webm": return prefix(0,[26,69,223,163]);
  default: return false;
 }
}

async function boundedForm(request){
 if(Number(request.headers.get("content-length")||0)>maxUploadBytes)
  throw new ApiError(413,"File exceeds the 15 MB limit.");
 if(!request.body)throw new ApiError(400,"Choose a file to upload.");
 // Apply the limit before parsing multipart data, including when Content-Length is absent.
 const reader=request.body.getReader();
 const chunks=[];
 let size=0;
 try{
  for(;;){
   const {done,value}=await reader.read();
   if(done)break;
   size+=value.byteLength;
   if(size>maxUploadBytes){
    await reader.cancel();
    throw new ApiError(413,"File exceeds the 15 MB limit.");
   }
   chunks.push(value);
  }
 }finally{reader.releaseLock();}
 try{
  return await new Response(new Blob(chunks),{headers:{"content-type":request.headers.get("content-type")}}).formData();
 }catch{throw new ApiError(400,"The upload could not be read. Choose the file again.");}
}

export async function intakeMemberMedia(request,env,memberId){
 const form=await boundedForm(request);
 const file=form.get("file");
 if(!(file instanceof File)||form.getAll("file").length!==1||!acceptedMedia.has(file.type)||file.size<1||file.size>maxMediaBytes)
  throw new ApiError(400,"Use a JPEG, PNG, WebP, MP4 or WebM file up to 15 MB.");
 const bytes=new Uint8Array(await file.arrayBuffer());
 if(!formatMatches(file.type,bytes))throw new ApiError(400,"The file contents do not match its format.");

 // Only the trusted internal scanner receives raw media. It receives no member ID or original filename.
 const scan=await env.PROFILE_MEDIA_SCANNER.fetch(new Request("https://scanner.internal/v1/scan",{
  method:"POST",headers:{"content-type":file.type},body:bytes,signal:AbortSignal.timeout(8_000)
 })).catch(()=>{throw new ApiError(503,"Media screening is temporarily unavailable.");});
 if(scan.body)void scan.body.cancel().catch(()=>{});
 if(scan.status===422)throw new ApiError(422,"This file could not pass media screening.");
 if(scan.status!==204)throw new ApiError(503,"Media screening is temporarily unavailable.");

 const id=crypto.randomUUID(),key=memberId+"/"+id;
 const stored=await env.PROFILE_MEDIA.put(key,bytes,{httpMetadata:{contentType:file.type}});
 if(!stored?.etag||stored.etag.length>200||stored.size!==file.size){
  await env.PROFILE_MEDIA.delete(key);
  throw new ApiError(503,"The private upload could not be stored.");
 }
 try{
  await env.DB.batch([
   env.DB.prepare("INSERT INTO profile_media(id,member_id,media_type,audience,moderation_status,storage_key,mime_type,size_bytes) SELECT ?,?,?,'hidden','pending',?,?,? FROM members WHERE id=? AND status='active' AND adult_assurance_status='passed'")
    .bind(id,memberId,acceptedMedia.get(file.type),key,file.type,file.size,memberId),
   // A foreign-key failure rolls both operations back if eligibility changed during screening.
   env.DB.prepare("INSERT INTO staged_member_media_scans(media_id,storage_etag) VALUES (?,?)").bind(id,stored.etag)
  ]);
 }catch(error){
  await env.PROFILE_MEDIA.delete(key);
  throw error;
 }
 return {ok:true,id,status:"pending"};
}

const acceptedConnection="i.state IN ('both_accepted','pending_payment','paid','completed') AND i.requester_approved_at IS NOT NULL AND i.recipient_approved_at IS NOT NULL AND julianday(i.expires_at)>julianday('now')";
const safeMember=(alias)=>alias+".status='active' AND "+alias+".adult_assurance_status='passed'";
const connect=" FROM introduction_requests i JOIN members a ON a.id=i.requester_id JOIN members b ON b.id=i.recipient_id";
const eligiblePair=acceptedConnection+" AND "+safeMember("a")+" AND "+safeMember("b")+
 " AND "+interactionOpenSql(true,"i.id")+" AND "+unblockedPairSql(true,"a.id","b.id");
const scannedApproval=" JOIN staged_member_media_scans s ON s.media_id=p.id"+
 " JOIN staged_media_moderation_audit audit ON audit.media_id=p.id AND audit.status='approved' AND audit.reviewed_etag=s.storage_etag";
const approvedMedia="p.moderation_status='approved' AND p.audience='hidden' AND p.storage_key=p.member_id||'/'||p.id";
const participants="((i.requester_id=p.member_id AND i.recipient_id=g.recipient_id) OR (i.recipient_id=p.member_id AND i.requester_id=g.recipient_id))";
const grantTable=" JOIN staged_telegram_media_grants g ON g.connection_id=i.id AND g.scope='mutual' AND g.revoked_at IS NULL JOIN profile_media p ON p.id=g.media_id";
const itemFields="p.id,p.media_type AS type,p.created_at AS createdAt";
const incoming= "SELECT "+itemFields+",p.storage_key,p.mime_type,p.size_bytes,s.storage_etag"+connect+grantTable+scannedApproval+
 " WHERE i.id=? AND g.recipient_id=? AND "+participants+" AND "+eligiblePair+" AND "+approvedMedia;

export function validMediaId(id){return typeof id==="string"&&idPattern.test(id);}

export async function mediaForConnection(env,memberId,connectionId){
 const connection=await env.DB.prepare("SELECT i.id"+connect+" WHERE i.id=? AND (i.requester_id=? OR i.recipient_id=?) AND "+eligiblePair)
  .bind(connectionId,memberId,memberId).first();
 if(!connection)return {available:false};
 const incomingItems=await env.DB.prepare(incoming+" ORDER BY p.created_at DESC,p.id LIMIT 20").bind(connectionId,memberId).all();
 const own=await env.DB.prepare("SELECT "+itemFields+
  ",EXISTS(SELECT 1 FROM staged_telegram_media_grants g WHERE g.connection_id=i.id AND g.media_id=p.id AND g.scope='mutual' AND g.revoked_at IS NULL AND "+participants+") AS shared"+
  connect+" JOIN profile_media p ON p.member_id=?"+scannedApproval+
  " WHERE i.id=? AND (i.requester_id=p.member_id OR i.recipient_id=p.member_id) AND "+eligiblePair+" AND "+approvedMedia+
  " ORDER BY shared DESC,p.created_at DESC,p.id LIMIT 20").bind(memberId,connectionId).all();
 return {
  available:true,
  incoming:(incomingItems.results||[]).map(({id,type,createdAt})=>({id,type,createdAt})),
  own:(own.results||[]).map(({id,type,createdAt,shared})=>({id,type,createdAt,shared:shared===1}))
 };
}

export async function setMediaGrant(env,memberId,{action,connectionId,mediaId}){
 if(!validMediaId(connectionId)||!validMediaId(mediaId)||!["share","revoke"].includes(action))
  throw new ApiError(400,"Choose a valid connection and media item.");
 if(action==="revoke"){
  await env.DB.prepare("UPDATE staged_telegram_media_grants SET revoked_at=datetime('now') WHERE connection_id=? AND media_id=? AND scope='mutual' AND revoked_at IS NULL AND EXISTS (SELECT 1 FROM profile_media WHERE id=? AND member_id=?)")
   .bind(connectionId,mediaId,mediaId,memberId).run();
  return {shared:false};
 }
 const update=await env.DB.prepare("INSERT INTO staged_telegram_media_grants(connection_id,media_id,recipient_id,scope)"+
  " SELECT i.id,p.id,CASE WHEN i.requester_id=p.member_id THEN i.recipient_id ELSE i.requester_id END,'mutual'"+
  connect+" JOIN profile_media p ON p.id=? AND p.member_id=?"+scannedApproval+
  " WHERE i.id=? AND (i.requester_id=p.member_id OR i.recipient_id=p.member_id) AND "+eligiblePair+" AND "+approvedMedia+
  " ON CONFLICT(connection_id,media_id,recipient_id,scope) DO UPDATE SET revoked_at=NULL,granted_at=CASE WHEN revoked_at IS NULL THEN granted_at ELSE datetime('now') END")
  .bind(mediaId,memberId,connectionId).run();
 if(update.meta?.changes!==1)throw new ApiError(409,"This media item cannot be shared with this connection.");
 return {shared:true};
}

export function singleMediaRange(header,size){
 if(!header)return null;
 const parts=/^bytes=(\d*)-(\d*)$/.exec(header);
 if(!parts||(!parts[1]&&!parts[2])||parts[1].length>9||parts[2].length>9)return false;
 const start=parts[1]?Number(parts[1]):size-Math.min(Number(parts[2]),size);
 const end=parts[1]&&parts[2]?Math.min(Number(parts[2]),size-1):size-1;
 return start>=size||end<start?false:{offset:start,length:end-start+1};
}

export async function memberMediaPlayback(request,env,memberId,connectionId,mediaId){
 const current=()=>env.DB.prepare(incoming+" AND p.id=?").bind(connectionId,memberId,mediaId).first();
 const file=await current();
 if(!file||acceptedMedia.get(file.mime_type)!==file.type||!Number.isInteger(file.size_bytes)||file.size_bytes<1||file.size_bytes>maxMediaBytes)
  throw new ApiError(404,"The media is no longer available.");
 const range=singleMediaRange(request.headers.get("range"),file.size_bytes);
 const headers={
  "cache-control":"private, no-store, max-age=0","content-type":file.mime_type,"accept-ranges":"bytes",
  "x-content-type-options":"nosniff","cross-origin-resource-policy":"same-origin",
  "content-security-policy":"default-src 'none'; frame-ancestors 'none'","referrer-policy":"no-referrer"
 };
 if(range===false)return new Response(null,{status:416,headers:{...headers,"content-range":"bytes */"+file.size_bytes}});
 const asset=await env.PROFILE_MEDIA.get(file.storage_key,{onlyIf:{etagMatches:file.storage_etag},...(range?{range}:{})});
 if(!asset?.body||asset.etag!==file.storage_etag||asset.size!==file.size_bytes||asset.httpMetadata?.contentType!==file.mime_type)
  throw new ApiError(404,"The media is no longer available.");
 // The viewer can be blocked or the grant revoked while R2 is responding.
 const refreshed=await current();
 if(!refreshed||refreshed.storage_etag!==file.storage_etag||refreshed.storage_key!==file.storage_key){
  await asset.body.cancel?.();
  throw new ApiError(404,"The media is no longer available.");
 }
 headers["content-length"]=String(range?.length??file.size_bytes);
 if(range)headers["content-range"]="bytes "+range.offset+"-"+(range.offset+range.length-1)+"/"+file.size_bytes;
 return new Response(asset.body,{status:range?206:200,headers});
}
