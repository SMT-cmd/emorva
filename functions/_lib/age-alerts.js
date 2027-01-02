const sql=(env,q,...a)=>env.DB.prepare(q).bind(...a);
const origin="https://emorva.afrinethub.com.ng";
const copy={
 test:["Emorva • Test notification\nTelegram review alerts are active. No action is required.","Open dashboard","/founder#founder-today"],
 pending:["A new age review is ready. Check its current status or review the submission privately.","Open age review","/founder#founder-reviews"],
 passed:["Our review team has verified your age. You can continue setting up your profile or return to Crown.","Open Emorva","/app?view=profile&section=age"],
 retry:["Our review team needs new photos to verify your age. Please upload a clear selfie and an ID showing your age or date of birth. Use Emorva’s private form. Never send documents in chat.","Upload new photos","/app?view=profile&section=age"],
 connected:["Review alerts are active. We’ll notify you when someone submits photos. Documents stay on Emorva.","Open dashboard","/founder#founder-today"]
};
async function deliver(env,chat,kind,transport,reviewId){
 const [text,label,path]=copy[kind];
 // An opaque routing hint only; the Founder session still gates every metadata and photo request.
 const link=kind==="pending"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(reviewId||"")?path+"="+reviewId:path;
 try{
  const r=await transport("https://api.telegram.org/bot"+env.TELEGRAM_BOT_TOKEN+"/sendMessage",{
   method:"POST",headers:{"content-type":"application/json"},signal:AbortSignal.timeout(4500),
   body:JSON.stringify({chat_id:chat,text,protect_content:true,reply_markup:{inline_keyboard:[[{text:label,url:origin+link}]]}})
  });
  const v=await r.json();
  if(r.ok&&v.ok===true&&v.result?.chat?.type==="private"&&String(v.result.chat.id)===chat)return null;
  return {code:"telegram_"+r.status,delay:Math.max(2,Number(v.parameters?.retry_after)||0)};
 }catch{return {code:"transport",delay:3}}
}
const usable=` FROM age_alerts a JOIN manual_age_reviews r ON r.id=a.review_id AND r.state=a.kind
 JOIN members m ON m.id=a.recipient AND m.status IN ('active','pending')
 LEFT JOIN age_alert_destinations d ON d.founder_id=m.id
 WHERE a.sent IS NULL AND a.created>unixepoch()-604800 AND a.attempts<8 AND a.due<=unixepoch()
 AND ((a.kind='pending' AND r.submitted>unixepoch()*1000-604800000 AND d.chat IS NOT NULL
 AND EXISTS(SELECT 1 FROM staged_founder_roles WHERE member_id=m.id)
 AND EXISTS(SELECT 1 FROM members applicant WHERE applicant.id=r.member_id AND applicant.id<>m.id AND applicant.status IN ('active','pending') AND applicant.adult_assurance_status<>'passed'))
 OR (a.kind<>'pending' AND m.id=r.member_id AND m.telegram_user_id IS NOT NULL AND r.consent_version IN ('manual-v1-telegram','manual-v2-agent-telegram')
 AND NOT EXISTS(SELECT 1 FROM manual_age_reviews newer WHERE newer.member_id=r.member_id AND newer.submitted>r.submitted)))`;
export async function flushAlerts(env,transport=fetch){
 if(!env.TELEGRAM_BOT_TOKEN||env.TELEGRAM_MEMBER_NOTIFICATIONS_ENABLED!=="true")return;
 const {results}=await sql(env,"SELECT a.review_id,a.kind,a.recipient,CASE WHEN a.kind='pending' THEN d.chat ELSE m.telegram_user_id END AS chat"+usable+" ORDER BY a.created LIMIT 6").all();
 for(const a of results){
  if(!/^[1-9][0-9]{0,15}$/.test(a.chat))continue;
  const args=[a.review_id,a.kind,a.recipient];
  const match=" WHERE review_id=? AND kind=? AND recipient=? AND sent IS NULL";
  const claim=await sql(env,"UPDATE age_alerts SET due=unixepoch()+60,attempts=attempts+1"+match+" AND rowid IN (SELECT a.rowid"+usable+" AND (CASE WHEN a.kind='pending' THEN d.chat ELSE m.telegram_user_id END)=?)",...args,a.chat).run();
  if(!claim.meta.changes)continue;
  const err=await deliver(env,a.chat,a.kind,transport,a.review_id);
  if(!err)await sql(env,"UPDATE age_alerts SET sent=unixepoch(),error=NULL"+match,...args).run();
  else await sql(env,"UPDATE age_alerts SET error=?,due=unixepoch()+max(?,min(3600,1<<attempts))"+match,err.code,err.delay,...args).run();
 }
}
export function dispatch(ctx){
 if(!ctx.waitUntil||!ctx.env.TELEGRAM_BOT_TOKEN)return;
 ctx.waitUntil((async()=>{
  try{
   await flushAlerts(ctx.env);
   const retry=await sql(ctx.env,"SELECT 1 FROM age_alerts WHERE sent IS NULL AND error IS NOT NULL AND due BETWEEN unixepoch() AND unixepoch()+4 AND attempts<8 LIMIT 1").first();
   if(retry){await new Promise(done=>setTimeout(done,4200));await flushAlerts(ctx.env)}
  }catch{console.warn("age_alert_delivery_deferred")}
 })());
}
export async function connectAlerts(env,token,chat,transport=fetch){
 if(!/^[a-f0-9]{48}$/.test(token)||!/^[1-9][0-9]{0,15}$/.test(chat))return false;
 const r=await sql(env,`UPDATE age_alert_destinations SET chat=?,connected=unixepoch(),confirmed=NULL,token=NULL,expires=NULL
 WHERE token=? AND expires>unixepoch() AND founder_id IN (SELECT member_id FROM staged_founder_roles)`,chat,token).run();
 if(!r.meta.changes)return false;
 if(!await deliver(env,chat,"connected",transport))await sql(env,"UPDATE age_alert_destinations SET confirmed=unixepoch() WHERE chat=?",chat).run();
 return true;
}

// Only an operator with database access can queue a check. Never take a chat,
// message or destination from a health request. Claim before sending once.
export async function deliverQueuedCheck(env,transport=fetch){
 if(!env.DB||env.TELEGRAM_MEMBER_NOTIFICATIONS_ENABLED!=="true"||!env.TELEGRAM_BOT_TOKEN)return;
 const next=await sql(env,`SELECT c.id,d.chat FROM age_alert_checks c
 JOIN staged_founder_roles f ON f.member_id=c.founder_id
 JOIN age_alert_destinations d ON d.founder_id=c.founder_id AND d.connected=c.paired_at
 WHERE c.claimed IS NULL AND c.requested BETWEEN unixepoch()-600 AND unixepoch()
 AND d.confirmed IS NOT NULL ORDER BY c.requested LIMIT 1`).first();
 if(!next||!/^[1-9][0-9]{0,15}$/.test(next.chat))return;
 const claim=await sql(env,`UPDATE age_alert_checks SET claimed=unixepoch() WHERE id=? AND claimed IS NULL
 AND EXISTS(SELECT 1 FROM age_alert_destinations d JOIN staged_founder_roles f ON d.founder_id=f.member_id
 WHERE d.founder_id=age_alert_checks.founder_id AND d.connected=age_alert_checks.paired_at AND d.chat=?)`,next.id,next.chat).run();
 if(!claim.meta.changes)return;
 const err=await deliver(env,next.chat,"test",transport);
 await sql(env,"UPDATE age_alert_checks SET error=?,delivered=CASE WHEN ? IS NULL THEN unixepoch() END WHERE id=?",err?.code??null,err?.code??null,next.id).run();
}
