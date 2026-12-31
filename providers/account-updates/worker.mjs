const query=(env,s,...args)=>env.DB.prepare(s).bind(...args);
const url="https://emorva.afrinethub.com.ng";
const subjects={passed:"Your age review is complete",retry:"New photos requested",published:"Your Crown entry is published",declined:"Your Crown entry was not approved",reminder:"Continue your Emorva registration"};
const descriptions={passed:"Your age has been verified. You can continue where you left off.",retry:"Please use the private form on Emorva to submit clearer photos. Never email ID photos.",published:"Your portrait is now on the Crown contestant list. Open Crown to get your sharing link.",declined:"Your portrait was not published. Contact support in Emorva if you have questions.",reminder:"You started registering but haven’t finished. This is your one reminder. If you no longer wish to continue, no action is needed."};
async function address(env,r){
 const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
 const [iv,box]=r.email_box.split(".");
 const key=await crypto.subtle.importKey("raw",bytes(env.JOURNEY_KEY),"AES-GCM",false,["decrypt"]);
 return new TextDecoder().decode(await crypto.subtle.decrypt({name:"AES-GCM",iv:bytes(iv),additionalData:new TextEncoder().encode(r.member_id)},key,bytes(box)));
}
async function reminders(env){
 const {results}=await query(env,`SELECT j.member_id,j.purpose,j.updated FROM signup_progress j JOIN members m ON j.member_id=m.id
 LEFT JOIN member_profiles p ON p.member_id=m.id
 WHERE j.consent_at IS NOT NULL AND j.email_box IS NOT NULL AND j.reminder_at IS NULL
 AND max(j.updated,j.consent_at) BETWEEN unixepoch()-604800 AND unixepoch()-86400
 AND m.status IN ('active','pending') AND j.purpose IN ('match','contest')
 AND NOT EXISTS(SELECT 1 FROM staged_founder_roles f WHERE f.member_id=m.id)
 AND NOT EXISTS(SELECT 1 FROM manual_age_reviews r WHERE r.member_id=m.id AND r.state IN ('pending','retry') AND r.submitted>unixepoch()*1000-604800000)
 AND (j.purpose='contest' OR coalesce(p.public_name,'')='' OR m.adult_assurance_status<>'passed')
 LIMIT 30`).all();
 for(const r of results){
  let skip=false;
  if(r.purpose==="contest"){
   const status=await env.CROWN.prepare(`SELECT (SELECT withdrawn_ms FROM crown_entries WHERE round_id=c.id AND member_id=?) withdrawn,
   EXISTS(SELECT 1 FROM crown_entries e WHERE e.round_id=c.id AND e.member_id=? AND (e.approved_ms IS NOT NULL OR e.withdrawn_ms IS NOT NULL OR EXISTS(SELECT 1 FROM crown_reviews WHERE photo_key=e.photo_key))) AS done,
   EXISTS(SELECT 1 FROM crown_entries e WHERE e.round_id=c.id AND e.member_id=?) AS submitted
   FROM crown_rounds c WHERE enabled=1 AND unixepoch()*1000 BETWEEN opens_ms AND closes_ms-1 LIMIT 1`).bind(r.member_id,r.member_id,r.member_id).first();
   skip=!status||status.done||!!(status.submitted&&await query(env,"SELECT 1 FROM members WHERE id=? AND adult_assurance_status='passed'",r.member_id).first());
  }
  const mark=query(env,"UPDATE signup_progress SET reminder_at=unixepoch() WHERE member_id=? AND updated=? AND reminder_at IS NULL AND consent_at IS NOT NULL",r.member_id,r.updated);
  if(skip)continue;
  await env.DB.batch([mark,query(env,"INSERT OR IGNORE INTO member_notices(member_id,kind,source) SELECT ?,'reminder','first' WHERE changes()=1",r.member_id)]);
 }
}
export async function processMail(env,transport=fetch){
 await reminders(env);
 await query(env,"DELETE FROM review_mail WHERE expires<=unixepoch()").run();
 const {results}=await query(env,`SELECT n.id,n.member_id,n.kind,coalesce(v.email_box,j.email_box) email_box,coalesce(j.destination,'/app') destination FROM member_notices n
 LEFT JOIN review_mail v ON v.member_id=n.member_id AND v.expires>unixepoch() AND n.kind IN ('passed','retry','declined','published')
 LEFT JOIN signup_progress j ON j.member_id=n.member_id AND j.consent_at<=n.created AND j.email_box IS NOT NULL
 JOIN members m ON m.id=n.member_id AND m.status IN ('active','pending')
 WHERE (v.member_id IS NOT NULL OR j.email_box IS NOT NULL) AND n.sent IS NULL AND n.attempts<5 AND n.due<=unixepoch() AND n.created>unixepoch()-82800
 AND (n.kind NOT IN ('passed','retry') OR EXISTS(SELECT 1 FROM manual_age_reviews r WHERE r.id=n.source AND r.state=n.kind AND NOT EXISTS(SELECT 1 FROM manual_age_reviews newer WHERE newer.member_id=r.member_id AND newer.submitted>r.submitted)))
 ORDER BY n.id LIMIT 20`).all();
 for(const r of results){
  const lock=await query(env,`UPDATE member_notices SET attempts=attempts+1,due=unixepoch()+900 WHERE id=? AND sent IS NULL AND due<=unixepoch()
   AND (EXISTS(SELECT 1 FROM signup_progress WHERE member_id=? AND consent_at IS NOT NULL AND email_box=?)
    OR (kind IN ('passed','retry','published','declined') AND EXISTS(SELECT 1 FROM review_mail WHERE member_id=? AND expires>unixepoch() AND email_box=?)))`,r.id,r.member_id,r.email_box,r.member_id,r.email_box).run();
  if(!lock.meta.changes)continue;
  try{
   const email=await address(env,r);
   const path=["published","declined"].includes(r.kind)?"/crown#join-crown":r.destination.startsWith("/crown")?r.destination:r.kind==="retry"?"/app?view=profile&section=age":"/app?view=profile";
   const res=await transport("https://api.resend.com/emails",{method:"POST",headers:{authorization:"Bearer "+env.SEND_KEY,"content-type":"application/json","idempotency-key":"emorva-notice-"+r.id},body:JSON.stringify({
    from:"Emorva <updates@mail.emorva.afrinethub.com.ng>",to:[email],subject:subjects[r.kind],
    text:descriptions[r.kind]+"\n\nContinue on Emorva\n"+url+path+(r.kind==="reminder"?"\n\nYou opted in to Emorva updates. Turn them off in Account → Notifications.\n"+url+"/app?view=profile&section=notifications":"\n\nThis message confirms a review you requested.")
   }),signal:AbortSignal.timeout(8000)});
   if(!res.ok){await query(env,"UPDATE member_notices SET error=? WHERE id=?","provider_"+res.status,r.id).run();if(res.status===429)break;continue}
   await query(env,"UPDATE member_notices SET sent=unixepoch(),error=NULL WHERE id=?",r.id).run();
  }catch{await query(env,"UPDATE member_notices SET error='delivery_failed' WHERE id=?",r.id).run()}
 }
}

export class UpdateTimer {
 constructor(ctx,env){this.ctx=ctx;this.env=env}
 async fetch(){
  const s=this.ctx.storage;
  if(await s.getAlarm()===null)await s.setAlarm(Date.now()+2000);
  return Response.json({scheduled:true,healthy:await s.get("healthy")??null},{headers:{"Cache-Control":"no-store"}});
 }
 async alarm(){
  await this.ctx.storage.setAlarm(Date.now()+300000);
  try{await processMail(this.env);await this.ctx.storage.put("healthy",true)}
  catch{await this.ctx.storage.put("healthy",false)}
 }
}
export default {async fetch(request,env){
 if(new URL(request.url).pathname!=="/health")return new Response(null,{status:404});
 return env.TIMER.get(env.TIMER.idFromName("account-updates")).fetch(request);
}};