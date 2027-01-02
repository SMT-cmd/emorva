import {welcomeTelegram} from "./telegram-channel-welcome.js";
import {replacementNoticeStores,currentReplacementRequest,verifiedReplacementEmail,replacementNoticePath,replacementNoticeText,noticeTable} from "../../providers/account-updates/worker.mjs";
const origin="https://emorva.afrinethub.com.ng";
const q=(db,s,...args)=>db.prepare(s).bind(...args);
async function telegramTarget(env,member){
 if(env.TELEGRAM_MEMBER_NOTIFICATIONS_ENABLED!=="true"||!env.TELEGRAM_BOT_TOKEN)return null;
 // Only an explicitly linked account with its latest age-review Telegram consent.
 const r=await q(env.DB,`SELECT m.telegram_user_id chat FROM members m WHERE m.id=? AND m.status IN ('active','pending') AND m.adult_assurance_status<>'failed' AND coalesce(m.identity_status,'')<>'rejected'
 AND (SELECT consent_version FROM manual_age_reviews a WHERE a.member_id=m.id ORDER BY a.submitted DESC,a.rowid DESC LIMIT 1) IN ('manual-v1-telegram','manual-v2-agent-telegram')`,member).first();
 if(!/^[1-9][0-9]{0,15}$/.test(r?.chat||""))return null;
 const stop=await q(env.DB,"SELECT 1 FROM sqlite_master WHERE type='table' AND name='staged_telegram_historical_guide_stops'").first();
 if(stop&&await q(env.DB,"SELECT 1 FROM staged_telegram_historical_guide_stops WHERE chat_id=?",r.chat).first())return null;
 return String(r.chat);
}
export async function flushReplacementNotices(env,{now=Date.now(),transport=fetch}={}){
 for(const db of await replacementNoticeStores(env)){
  // A crash after the one-time transport claim is uncertain, not permission to retry.
  await q(db,"UPDATE crown_replacement_notices SET state='check' WHERE state='sending' AND attempted_ms<?",now-900000).run();
  const {results}=await q(db,"SELECT * FROM crown_replacement_notices WHERE state='queued' ORDER BY created_ms LIMIT 6").all();
  for(const n of results){
   if(!await currentReplacementRequest(env,n,now)){await q(db,"UPDATE crown_replacement_notices SET state='cancelled' WHERE event=? AND state='queued'",n.event).run();continue}
   const chat=await telegramTarget(env,n.member_id);
   const fallback=async from=>{
    const mail=await verifiedReplacementEmail(env,n.member_id,now);
    await q(db,"UPDATE crown_replacement_notices SET state=?,channel=? WHERE event=? AND state=?",mail?"email_queued":"unavailable",mail?"email":null,n.event,from).run();
   };
   if(!chat){await fallback("queued");continue}
   if(await telegramTarget(env,n.member_id)!==chat)continue;
   const claim=await q(db,"UPDATE crown_replacement_notices SET state='sending',channel='telegram',attempted_ms=? WHERE event=? AND state='queued'",now,n.event).run();
   if(!claim.meta.changes)continue;
   if(!await currentReplacementRequest(env,n,now)||await telegramTarget(env,n.member_id)!==chat){await q(db,"UPDATE crown_replacement_notices SET state='cancelled' WHERE event=? AND state='sending' AND channel='telegram'",n.event).run();continue}
   let state="check",receipt=null;
   try{
    const result=await welcomeTelegram(env,"sendMessage",{chat_id:chat,text:replacementNoticeText,protect_content:true,disable_web_page_preview:true,reply_markup:{inline_keyboard:[[{text:"Replace my portrait",url:origin+replacementNoticePath}]]}},transport);
    if(result?.chat?.type==="private"&&String(result.chat.id)===chat&&Number.isSafeInteger(result.message_id)&&result.message_id>0){state="accepted";receipt=String(result.message_id)}
   }catch(e){
    // Explicit rejection by Telegram means no message was accepted. Only then
    // is the already-authorized verified email a safe fallback.
    if([400,403].includes(e?.providerStatus)){await fallback("sending");continue}
   }
   await q(db,"UPDATE crown_replacement_notices SET state=?,accepted_ms=?,receipt=? WHERE event=? AND state='sending' AND channel='telegram'",state,state==="accepted"?now:null,receipt,n.event).run();
  }
 }
}
export function dispatchReplacementNotices(ctx){
 if(typeof ctx?.waitUntil==="function")ctx.waitUntil(flushReplacementNotices(ctx.env).catch(()=>console.warn("replacement notice deferred")));
}
export async function memberReplacementRequested(env,member){
 for(const db of await replacementNoticeStores(env)){
  const {results}=await q(db,"SELECT * FROM crown_replacement_notices WHERE member_id=? ORDER BY created_ms DESC LIMIT 5",member).all();
  for(const n of results)if(await currentReplacementRequest(env,n))return true;
 }
 return false;
}
export async function flagNoticeStatuses(env,tasks){
 const data=new Map();if(!tasks.length||!await noticeTable(env.DB))return data;
 const events=tasks.map(t=>"flag:"+t);const {results}=await q(env.DB,"SELECT event,state,channel FROM crown_replacement_notices WHERE event IN ("+events.map(()=>"?").join(",")+")",...events).all();
 for(const r of results)data.set(r.event.slice(5),{state:r.state,channel:r.channel});return data;
}
