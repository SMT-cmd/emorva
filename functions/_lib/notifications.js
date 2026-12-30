import {alertDevices} from "./browser-alerts.js";
import {interactionOpenSql,memberBlockingGuardEnabled,unblockedPairSql} from "./member-blocking.js";

// Notifications are best-effort. Never make the database transaction depend on delivery.
export async function notifyMember(env,memberId,text,context){
 if(!env.DB)return false;
 const blocking=memberBlockingGuardEnabled(env);
 const {fromMemberId,interactionId}=context||{};
 if(blocking&&(!fromMemberId||!interactionId||fromMemberId===memberId))return false;
 try{
  const gate=blocking?" AND EXISTS (SELECT 1 FROM introduction_requests i WHERE i.id=? AND ? IN (i.requester_id,i.recipient_id) AND m.id IN (i.requester_id,i.recipient_id) AND "+
   interactionOpenSql(true,"i.id")+" AND "+unblockedPairSql(true,"i.requester_id","i.recipient_id")+")":"";
  const push=env.BROWSER_PUSH_KEY?alertDevices(env,memberId,gate,blocking?[interactionId,fromMemberId]:[]).catch(()=>false):Promise.resolve(false);
  if(env.TELEGRAM_MEMBER_NOTIFICATIONS_ENABLED!=="true"||!env.TELEGRAM_BOT_TOKEN)return push;
  const telegram=async()=>{
  const member=await env.DB.prepare("SELECT m.telegram_user_id FROM members m JOIN staged_website_notification_optins o ON o.member_id=m.id WHERE m.id=? AND m.status='active' AND m.adult_assurance_status='passed'"+gate)
   .bind(memberId,...(blocking?[interactionId,fromMemberId]:[])).first();
  if(!member?.telegram_user_id)return false;
  const r=await fetch("https://api.telegram.org/bot"+env.TELEGRAM_BOT_TOKEN+"/sendMessage",{
   method:"POST",headers:{"content-type":"application/json"},
   body:JSON.stringify({chat_id:member.telegram_user_id,text,disable_web_page_preview:true})
  });
  return r.ok;
  };
  const sent=await Promise.all([push,telegram().catch(()=>false)]);
  return sent.some(Boolean);
 }catch{return false}
}
