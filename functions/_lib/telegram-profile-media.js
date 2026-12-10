import {interactionOpenSql,memberBlockingGuardEnabled,unblockedPairSql} from "./member-blocking.js";

const baseEligibleMediaSql=
 "SELECT p.telegram_file_id,p.media_type FROM staged_telegram_media_grants g JOIN profile_media p ON p.id=g.media_id JOIN introduction_requests i ON i.id=g.connection_id JOIN members owner ON owner.id=p.member_id JOIN members viewer ON viewer.id=g.recipient_id JOIN member_profiles vp ON vp.member_id=viewer.id WHERE g.connection_id=? AND g.media_id=? AND g.scope=? AND viewer.telegram_user_id=? AND g.revoked_at IS NULL AND p.telegram_file_id IS NOT NULL AND p.audience<>'hidden' AND p.moderation_status='approved' AND owner.status='active' AND viewer.status='active' AND owner.adult_assurance_status='passed' AND viewer.adult_assurance_status='passed' AND vp.permits_invites=1 AND julianday(i.expires_at)>julianday('now') AND ((i.requester_id=p.member_id AND i.recipient_id=viewer.id) OR (i.recipient_id=p.member_id AND i.requester_id=viewer.id)) AND ((g.scope='preview' AND i.state IN ('requested','both_accepted')) OR (g.scope='mutual' AND i.state='both_accepted' AND i.requester_approved_at IS NOT NULL AND i.recipient_approved_at IS NOT NULL))";

export function eligibleMediaSql(blocking=false){
 return baseEligibleMediaSql+" AND "+interactionOpenSql(blocking,"i.id")+" AND "+unblockedPairSql(blocking,"owner.id","viewer.id");
}
// Use the verified recipient from trusted Telegram context, never a chat ID
// supplied by a standalone request. This helper does not send media.
export async function getEligibleTelegramMedia(env,{connectionId,mediaId,scope,verifiedRecipient}){
 if(!env.DB||typeof verifiedRecipient!=="string"||!/^[1-9]\d{0,19}$/.test(verifiedRecipient)||!["preview","mutual"].includes(scope))return null;
 return env.DB.prepare(eligibleMediaSql(memberBlockingGuardEnabled(env)))
  .bind(connectionId,mediaId,scope,verifiedRecipient).first();
}

export function extractTelegramProfileMedia(message){
 if(message?.chat?.type!=="private"||message.from?.is_bot||!Number.isSafeInteger(message.from?.id)||message.from.id<=0||message.from.id!==message.chat.id)return null;
 const type=message.video?"video":Array.isArray(message.photo)?"photo":null;
 const item=type==="video"?message.video:type==="photo"?message.photo.at(-1):null;
 if(!item||typeof item.file_id!=="string"||item.file_id.length<1||item.file_id.length>512||typeof item.file_unique_id!=="string"||item.file_unique_id.length<1||item.file_unique_id.length>256)return null;
 if(!Number.isSafeInteger(item.file_size)||item.file_size<1||item.file_size>(type==="video"?20:8)*1024*1024)return null;
 if(type==="video"&&(!Number.isInteger(item.duration)||item.duration<1||item.duration>30))return null;
 return {type,fileId:item.file_id,uniqueId:item.file_unique_id,ownerTelegramId:String(message.from.id),moderationStatus:"pending",audience:"hidden"};
}
export function buildProtectedTelegramSend(media,verifiedRecipient){
 if(!media||!/^[1-9]\d{0,19}$/.test(verifiedRecipient)||typeof media.telegram_file_id!=="string")return null;
 if(media.media_type==="photo")return {method:"sendPhoto",payload:{chat_id:verifiedRecipient,photo:media.telegram_file_id,protect_content:true}};
 if(media.media_type==="video")return {method:"sendVideo",payload:{chat_id:verifiedRecipient,video:media.telegram_file_id,protect_content:true}};
 return null;
}
