import {introExchangeEnabled} from "./intro-exchange.js";

export const requiresTelegramUploadConsent=env=>introExchangeEnabled(env)||env.TELEGRAM_ALBUM_UPLOAD_CONSENT_REQUIRED==="true";
const memberEligible="m.status IN ('active','pending') AND m.adult_assurance_status IN ('unverified','pending','passed') AND m.identity_status<>'rejected'";
const matching=" FROM staged_telegram_album_upload_consent c JOIN members m ON m.id=c.member_id AND m.telegram_user_id=c.telegram_user_id";
export const albumUploadGate=(member,mid)=>"EXISTS(SELECT 1 FROM staged_telegram_album_upload_consent c WHERE c.member_id="+member+".id AND c.telegram_user_id="+member+".telegram_user_id AND c.accepted_after_message_id IS NOT NULL AND "+mid+">c.accepted_after_message_id)";
export async function uploadConsentStatus(env,sender,memberId=null,mid=Number.MAX_SAFE_INTEGER){
 if(!requiresTelegramUploadConsent(env))return "accepted";
 const row=await env.DB.prepare("SELECT c.accepted_after_message_id AS after_id FROM members m LEFT JOIN staged_telegram_album_upload_consent c ON c.member_id=m.id AND c.telegram_user_id=m.telegram_user_id WHERE m.telegram_user_id=? AND (? IS NULL OR m.id=?) AND "+memberEligible).bind(sender,memberId,memberId).first();
 return !row?"unavailable":row.after_id==null?"required":mid>row.after_id?"accepted":"resend";
}
export async function openUploadConsent(env,sender){
 const nonce=crypto.randomUUID();
 const row=await env.DB.prepare("INSERT INTO staged_telegram_album_upload_consent (member_id,telegram_user_id,prompt_nonce) SELECT m.id,m.telegram_user_id,? FROM members m WHERE m.telegram_user_id=? AND "+memberEligible+
  " ON CONFLICT(member_id) DO UPDATE SET prompt_nonce=staged_telegram_album_upload_consent.prompt_nonce WHERE staged_telegram_album_upload_consent.telegram_user_id=excluded.telegram_user_id AND staged_telegram_album_upload_consent.accepted_after_message_id IS NULL RETURNING prompt_nonce").bind(nonce,sender).first();
 return row?.prompt_nonce||null;
}
export async function pendingUploadConsent(env,sender,nonce){
 return Boolean(await env.DB.prepare("SELECT 1"+matching+" WHERE c.telegram_user_id=? AND c.prompt_nonce=? AND c.accepted_after_message_id IS NULL AND "+memberEligible).bind(sender,nonce).first());
}
export async function acceptUploadConsent(env,sender,nonce,mid){
 if(!Number.isSafeInteger(mid)||mid<1)return false;
 const r=await env.DB.prepare("UPDATE staged_telegram_album_upload_consent SET accepted_after_message_id=?,accepted_at=datetime('now') WHERE telegram_user_id=? AND prompt_nonce=? AND accepted_after_message_id IS NULL AND EXISTS(SELECT 1 FROM members m WHERE m.id=member_id AND m.telegram_user_id=? AND "+memberEligible+")").bind(mid,sender,nonce,sender).run();
 return Number(r?.meta?.changes||0)===1;
}
