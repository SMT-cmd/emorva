import {once,direct} from "./review-delivery.js";
import {assigned,finishCrown} from "./review-tasks.js";
export async function reminders(env){
 if(env.TELEGRAM_MEMBER_NOTIFICATIONS_ENABLED!=="true")return;
 const founder=await env.DB.prepare("SELECT chat FROM age_alert_destinations d JOIN staged_founder_roles f ON f.member_id=d.founder_id WHERE chat IS NOT NULL LIMIT 1").first();
 const {results}=await env.DB.prepare(`SELECT t.*,a.display_name,am.telegram_user_id chat,unixepoch()-t.created elapsed,(SELECT decision FROM review_recommendations WHERE task_id=t.id) recommendation
 FROM review_tasks t LEFT JOIN staged_agent_applications a ON a.member_id=t.agent
 LEFT JOIN members am ON am.id=t.agent AND EXISTS(SELECT 1 ${assigned.replace("review_tasks t ","review_tasks t2 ").replaceAll("t.","t2.")} WHERE t2.id=t.id)
 WHERE t.seen IS NULL AND t.created>unixepoch()-604800 AND (t.outcome IS NULL OR t.outcome IN ('passed','retry','approve','decline'))
 AND (NOT EXISTS(SELECT 1 FROM review_delivery WHERE event=(CASE WHEN t.outcome IS NULL THEN 'backup:' ELSE 'done:' END)||t.id) OR (t.outcome IS NULL AND EXISTS(SELECT 1 FROM review_recommendations r WHERE r.task_id=t.id) AND NOT EXISTS(SELECT 1 FROM review_delivery WHERE event='recommendation:'||t.id)))
 AND (t.round<>'match' OR EXISTS(SELECT 1 FROM manual_age_reviews r WHERE r.id=substr(t.ref,7) AND r.state IN ('pending','passed')))
 AND (t.outcome IS NOT NULL OR EXISTS(SELECT 1 FROM review_recommendations r WHERE r.task_id=t.id) OR t.flagged IS NOT NULL OR am.telegram_user_id IS NULL OR unixepoch()-t.created>=900 OR NOT EXISTS(SELECT 1 FROM review_delivery WHERE event='task:'||t.id))
 ORDER BY t.created LIMIT 10`).all();
 for(const t of results){

  if(!t.outcome&&t.kind==="crown"){
   const e=await env.CROWN_BUILD_WAVE_DB.prepare("SELECT e.withdrawn_ms,e.approved_ms,r.decision,r.reviewer FROM crown_entries e LEFT JOIN crown_reviews r ON r.photo_key=e.photo_key WHERE e.round_id=? AND e.slug=? AND e.member_id=?").bind(t.round,t.ref,t.applicant).first();
   if(!e||e.withdrawn_ms||e.approved_ms){await finishCrown(env,t.round,t.ref,e?.decision||"withdraw",e?.reviewer||null);continue}
  }
  const label=t.round==="match"?"Matchmaking clearance":t.kind==="age"?"Age check":"Crown portrait";
  const notify=(type,owner,text)=>{
   const chat=owner?founder?.chat:t.chat;
   if(chat)return once(env,type+":"+t.id,()=>direct(env,chat,text,"Open reviews",owner?(t.kind==="crown"&&!t.outcome?"/crown?manage=1#review-entries":"/founder#founder-reviews"):"/app/credits?from=agent#agent-members"));
  };
  if(t.outcome){
   const byAgent=t.actor===t.agent;
   await notify("done",byAgent,label+" reviewed by "+(byAgent?t.display_name||"the assigned agent":"the founder")+". Open the result to mark it seen"+(byAgent?" or flag it.":"."));
  }else{
   if(t.chat&&!t.flagged&&!t.recommendation)await notify("task",false,label+" ready. Please review your member’s submission privately on Emorva.");
   if(t.recommendation)await notify("recommendation",true,label+" recommendation received. The final decision is yours.");
   if((t.elapsed>=900||!t.chat||t.flagged)&&!t.recommendation){
    if(t.kind==="crown"||t.round==="match")await notify("backup",true,label+" is waiting for your review.");
    else await once(env,"backup:"+t.id,async()=>1); // Existing age_alerts handles escalation.
   }
  }
 }
}
export async function missed(env){
 if(env.TELEGRAM_MEMBER_NOTIFICATIONS_ENABLED!=="true")return;
 const f=await env.DB.prepare("SELECT chat FROM age_alert_destinations d JOIN staged_founder_roles f ON f.member_id=d.founder_id WHERE chat IS NOT NULL LIMIT 1").first();
 if(!f?.chat)return;
 const {results}=await env.DB.prepare(`SELECT n.id,n.kind,p.public_name,
 CASE WHEN s.contacts=1 THEN m.telegram_user_id END tg
 FROM member_notices n JOIN members m ON m.id=n.member_id
 LEFT JOIN review_sharing s ON s.member_id=m.id LEFT JOIN member_profiles p ON p.member_id=m.id
 WHERE n.kind IN ('passed','published') AND n.created BETWEEN unixepoch()-604800 AND unixepoch()-1200
 AND n.sent IS NULL AND m.status='active' AND m.adult_assurance_status='passed'
 AND NOT EXISTS(SELECT 1 FROM age_alerts WHERE review_id=n.source AND kind='passed' AND sent IS NOT NULL)
 AND NOT EXISTS(SELECT 1 FROM review_delivery WHERE event='follow:'||n.id OR (event IN ('vote:'||n.id,'push:'||n.id) AND state='sent'))
 ORDER BY n.id LIMIT 3`).all();
 for(const r of results){
  const note=r.kind==="passed"?"Your age is verified. Continue at https://emorva.afrinethub.com.ng/app":"Please check your Crown entry at https://emorva.afrinethub.com.ng/crown";
  const contact=/^[1-9][0-9]{0,15}$/.test(r.tg)?String(r.tg):null;
  await once(env,"follow:"+r.id,async()=>{
   const {welcomeTelegram}=await import("./telegram-channel-welcome.js");
   const buttons=[[{text:"Copy message",copy_text:{text:note}}],[{text:"Open members",url:"https://emorva.afrinethub.com.ng/founder#founder-members"}]];
   if(contact)buttons.push([{text:"Open Telegram chat",url:"tg://user?id="+contact}]);
   const msg=await welcomeTelegram(env,"sendMessage",{chat_id:String(f.chat),protect_content:true,text:"Delivery unconfirmed · "+(r.public_name||"Member")+" · #"+r.id+"\n"+note,reply_markup:{inline_keyboard:buttons}});
   return msg.chat?.type==="private"&&String(msg.chat.id)===String(f.chat)?msg.message_id:null;
  });
 }
}
