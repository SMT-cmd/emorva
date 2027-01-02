import {dispatchReplacementNotices,flagNoticeStatuses} from "../_lib/crown-replacement-notices.js";
import {replacementGrant} from "../_lib/crown-replacement.js";
import {ApiError,bodyJson,responseError} from "../_lib/auth.js";
import {founderAccess} from "../_lib/founder-access.js";
import {getWebsiteMember} from "../_lib/website-member.js";
import {sameOrigin} from "../_lib/telegram-web-session.js";
import {assigned,eligible,network,reviewerRole,clearMatch,recommend} from "../_lib/review-tasks.js";
const headers={"cache-control":"private, no-store","referrer-policy":"no-referrer","cross-origin-resource-policy":"same-origin"};
const reply=data=>Response.json(data,{headers});
export async function onRequestPost({request,env,waitUntil}){
 try{
  sameOrigin(request);
  const b=await bodyJson(request,2048),owner=b.owner===true;
  const actor=owner?(await founderAccess(request,env))?.memberId:(await getWebsiteMember(request,env))?.id;
  if(!actor)throw new ApiError(403,"Please sign in again.");
  const q=(s,...a)=>env.DB.prepare(s).bind(...a);
  if(b.action==="sharing"&&!owner){
   const a=await q(network+" AND n.member_id=?",actor).first();
   if(b.save===true){
    if(b.agent&&a?.agent_id!==b.agent)throw new ApiError(409,"Please refresh your profile.");
    await q("INSERT INTO review_sharing(member_id,agent,contacts) VALUES(?,?,?) ON CONFLICT(member_id) DO UPDATE SET agent=excluded.agent,contacts=excluded.contacts,changed=unixepoch()",actor,b.agent||null,Number(b.contacts===true)).run();
   }
   const s=await q("SELECT agent,contacts FROM review_sharing WHERE member_id=?",actor).first();
   return reply({agent:a?.agent_id,name:a?.display_name,share:!!a&&a.agent_id===s?.agent,contacts:!!s?.contacts});
  }
  if(b.action==="option"&&!owner){
   const row=await q(eligible,actor).first();
   return reply(row?{name:row.display_name,agent:row.agent_id}:{});
  }
  if(!owner&&!await q("SELECT 1 FROM ("+reviewerRole+") WHERE agent_id=?",actor).first())throw new ApiError(403,"Agent access required.");
  const scope=owner?" FROM review_tasks t LEFT JOIN staged_agent_applications a ON a.member_id=t.agent WHERE ? IS NOT NULL ":assigned+" WHERE t.agent=? ";
  if(b.action==="list"){
   const rows=await q(`SELECT t.id,t.kind,t.ref,t.round,t.outcome,t.flagged,t.seen,(SELECT decision FROM review_recommendations WHERE task_id=t.id) recommendation,(SELECT seen FROM review_recommendations WHERE task_id=t.id) recommendationSeen,
    coalesce(a.display_name,'Assigned agent') agentName, CASE WHEN t.actor=t.agent THEN coalesce(a.display_name,'Assigned agent') ELSE 'Founder' END reviewer,
    CASE WHEN t.actor=t.agent THEN 1 ELSE 0 END byAgent,
    (SELECT CASE WHEN r.consent_version IN ('manual-v2-agent','manual-v2-agent-telegram') AND r.state='pending' THEN 1 ELSE 0 END FROM manual_age_reviews r WHERE r.id=substr(t.ref,7) AND r.member_id=t.applicant AND t.round='match') agentEvidence,
    (SELECT adult_assurance_status='passed' AND status='active' FROM members WHERE id=t.applicant) ready,
    (SELECT public_name FROM member_profiles WHERE member_id=t.applicant AND t.round='match') name
    ${scope} AND (t.kind='crown' OR (t.round='match' AND EXISTS(SELECT 1 FROM manual_age_reviews r WHERE r.id=substr(t.ref,7) AND r.member_id=t.applicant AND (r.state IN ('pending','passed') OR (t.flagged IS NOT NULL AND t.outcome='approve' AND r.state='retry')))))
    AND (t.outcome IN ('approve','decline','passed','retry') OR (t.outcome IS NULL AND (t.round='match' OR t.created>unixepoch()-604800)))
    ORDER BY t.seen IS NULL DESC,t.created DESC LIMIT 80`,actor).all();
   if(owner){const statuses=await flagNoticeStatuses(env,rows.results.filter(t=>t.kind==="crown"&&t.flagged&&!t.outcome).map(t=>t.id));return reply({rows:rows.results.map(t=>({...t,...(statuses.has(t.id)?{notification:statuses.get(t.id)}:{})}))});}
   const counts=await q(`SELECT count(*) total,coalesce(sum(mp.gender='male'),0) men,coalesce(sum(mp.gender='female'),0) women
    FROM (${network} AND n.agent_id=?) e LEFT JOIN review_sharing s ON s.member_id=e.member_id AND s.agent=e.agent_id LEFT JOIN member_profiles mp ON mp.member_id=s.member_id`,actor).first();
   const profiles=await q(`SELECT p.public_name name,p.gender,p.age_years age,p.city,p.state_region region,m.adult_assurance_status status
   FROM (${network} AND n.agent_id=?) e
   JOIN review_sharing s ON s.member_id=e.member_id AND s.agent=e.agent_id
   JOIN member_profiles p ON p.member_id=e.member_id JOIN members m ON m.id=e.member_id LIMIT 200`,actor).all();
   return reply({rows:rows.results,counts,profiles:profiles.results});
  }
  const t=await q("SELECT t.*"+scope+" AND t.id=?",actor,b.id).first();
  if(!t)throw new ApiError(403,"Review unavailable.");
  const recommendation=await q("SELECT decision,seen FROM review_recommendations WHERE task_id=?",t.id).first();
  if(["recommend-approve","recommend-decline"].includes(b.action)){
   if(owner||t.outcome||t.flagged)throw new ApiError(403,"Only the assigned agent can recommend on a pending review.");
   if(t.kind==="crown"&&!await env.CROWN_BUILD_WAVE_DB.prepare("SELECT 1 FROM crown_entries WHERE round_id=? AND slug=? AND member_id=? AND approved_ms IS NULL AND withdrawn_ms IS NULL").bind(t.round,t.ref,t.applicant).first())throw new ApiError(409,"This entry has changed.");
   await recommend(env,actor,t.id,b.action==="recommend-approve"?"approve":"decline");
   return reply({ok:true});
  }
  if(!t.outcome&&owner&&recommendation&&b.action==="seen"){
   await q("UPDATE review_recommendations SET seen=unixepoch() WHERE task_id=? AND seen IS NULL AND EXISTS(SELECT 1 FROM review_tasks t JOIN staged_founder_roles f ON f.member_id=? WHERE t.id=review_recommendations.task_id AND t.outcome IS NULL)",t.id,actor).run();
   return reply({ok:true});
  }
  if(!t.outcome&&owner&&b.action==="flag"&&!t.flagged){
   const result=await q("UPDATE review_tasks SET flagged=unixepoch(),flag_by=? WHERE id=? AND flagged IS NULL AND outcome IS NULL AND EXISTS(SELECT 1 FROM staged_founder_roles WHERE member_id=?)",actor,t.id,actor).run();
   if(!result.meta.changes)throw new ApiError(409,"Refresh your reviews.");
   await q("INSERT INTO admin_audit(id,actor,action,subject) VALUES(?,?,?,?)",crypto.randomUUID(),actor,"flag:pending:"+t.kind,t.id).run();
   if(t.kind==="crown")dispatchReplacementNotices({env,waitUntil});
   return reply({ok:true});
  }
  if(t.round==="match"&&["approve","decline"].includes(b.action)){
   if(!owner)throw new ApiError(403,"Only the Founder can finalize a review.");
   await clearMatch(env,actor,owner,t.id,b.action);
   return reply({ok:true});
  }
  if(b.action==="portrait"&&(owner||!t.flagged)&&t.kind==="crown"&&!t.outcome&&t.created>Date.now()/1000-604800){
   const photo=await env.CROWN_BUILD_WAVE_DB.prepare("SELECT p.jpeg,e.display_name,e.member_id,e.slug,e.photo_key,e.approved_ms,e.withdrawn_ms FROM crown_entries e JOIN crown_photos p ON p.photo_key=e.photo_key WHERE e.round_id=? AND e.slug=? AND e.member_id=? AND e.withdrawn_ms IS NULL AND e.approved_ms IS NULL").bind(t.round,t.ref,t.applicant).first();
   if(!photo||(owner&&(await replacementGrant(env,env.CROWN_BUILD_WAVE_DB,t.round,photo))?.required))throw new ApiError(409,"This entry is waiting for its replacement portrait.");
   await q("INSERT INTO admin_audit(id,actor,action,subject) VALUES(?,?,'crown:view',?)",crypto.randomUUID(),actor,t.id).run();
   let bytes="";
   for(const byte of new Uint8Array(photo.jpeg))bytes+=String.fromCharCode(byte);
   return reply({name:photo.display_name,selfie:"data:image/jpeg;base64,"+btoa(bytes)});
  }
  if(!["approve","decline","passed","retry"].includes(t.outcome)||owner!==(t.actor===t.agent))throw new ApiError(409,"Refresh your reviews.");
  if(owner&&b.action==="flag"&&!t.flagged){
   // For a completed, consented age decision, the evidence has already been deleted.
   // A Founder flag revokes clearance and requests fresh evidence, rather than pretending
   // the deleted submission can be verified again. Keep the original actor and audit.
   if(t.kind==="age"&&t.round==="match"&&t.outcome==="approve"){
    const ref=t.ref.slice(6),age=await q("SELECT 1 FROM manual_age_reviews WHERE id=? AND member_id=? AND state='passed' AND reviewer=? AND consent_version IN ('manual-v2-agent','manual-v2-agent-telegram')",ref,t.applicant,t.agent).first();
    if(age){
     const audit=crypto.randomUUID();
     const ops=[q("UPDATE review_tasks SET flagged=unixepoch(),flag_by=?,seen=unixepoch() WHERE id=? AND actor=agent AND outcome='approve' AND flagged IS NULL AND EXISTS(SELECT 1 FROM staged_founder_roles WHERE member_id=?) AND EXISTS(SELECT 1 FROM manual_age_reviews r WHERE r.id=? AND r.state='passed' AND r.reviewer=review_tasks.agent AND NOT EXISTS(SELECT 1 FROM manual_age_reviews newer WHERE newer.member_id=r.member_id AND (newer.submitted>r.submitted OR (newer.submitted=r.submitted AND newer.rowid>r.rowid))))",actor,t.id,actor,ref),
      q("INSERT INTO admin_audit(id,actor,action,subject) SELECT ?,?,'flag:age:approve',? WHERE changes()=1",audit,actor,t.id),
      q("UPDATE manual_age_reviews SET state='retry' WHERE id=? AND EXISTS(SELECT 1 FROM admin_audit WHERE id=?)",ref,audit),
      q("UPDATE members SET adult_assurance_status='unverified',age_assured_at=NULL WHERE id=? AND EXISTS(SELECT 1 FROM admin_audit WHERE id=?)",t.applicant,audit),
      q("UPDATE member_profiles SET visibility='hidden',permits_invites=0 WHERE member_id=? AND EXISTS(SELECT 1 FROM admin_audit WHERE id=?)",t.applicant,audit),
      q("INSERT OR IGNORE INTO age_alerts(review_id,kind,recipient) SELECT id,state,member_id FROM manual_age_reviews WHERE id=? AND consent_version='manual-v2-agent-telegram' AND EXISTS(SELECT 1 FROM admin_audit WHERE id=?)",ref,audit)];
     const [result]=await env.DB.batch(ops);
     if(!result.meta.changes)throw new ApiError(409,"This decision has changed. Refresh your reviews.");
     return reply({ok:true});
    }
   }
   const next=crypto.randomUUID();
   if(t.kind==="crown"){
    if(t.outcome!=="approve")throw new ApiError(409,"Declined photos are deleted. A new submission is required.");
    const db=env.CROWN_BUILD_WAVE_DB;
    // Preserve the original decision before reopening. Each task can be reopened only once.
    const old=await db.prepare("SELECT r.decided_ms FROM crown_reviews r JOIN crown_entries e USING(photo_key) WHERE e.round_id=? AND e.slug=? AND r.reviewer=? AND r.decision='approve'").bind(t.round,t.ref,t.agent).first();
    if(old)await q("INSERT OR IGNORE INTO admin_audit(id,actor,action,subject,created_at) VALUES(?,?,'crown:approve',?,datetime(?/1000,'unixepoch'))","original:"+t.id,t.agent,t.id,old.decided_ms).run();
    const [reset]=await db.batch([
     db.prepare(`UPDATE crown_entries SET approved_ms=NULL WHERE round_id=? AND slug=? AND member_id=? AND withdrawn_ms IS NULL
       AND approved_ms IS NOT NULL AND EXISTS(SELECT 1 FROM crown_reviews r WHERE r.photo_key=crown_entries.photo_key AND r.reviewer=? AND r.decision='approve')`).bind(t.round,t.ref,t.applicant,t.agent),
     db.prepare("DELETE FROM crown_reviews WHERE changes()=1 AND photo_key=(SELECT photo_key FROM crown_entries WHERE round_id=? AND slug=?)").bind(t.round,t.ref)
    ]);
    if(!reset.meta.changes&&!await db.prepare("SELECT 1 FROM crown_entries WHERE round_id=? AND slug=? AND member_id=? AND withdrawn_ms IS NULL AND approved_ms IS NULL").bind(t.round,t.ref,t.applicant).first())throw new ApiError(409,"This entry has changed.");
   }
   const ops=[q("UPDATE review_tasks SET id=?,flagged=unixepoch(),flag_by=?,seen=NULL,actor=NULL,outcome=NULL,created=unixepoch() WHERE id=? AND actor=agent AND outcome=? AND flagged IS NULL",next,actor,t.id,t.outcome)];
   ops.push(q("INSERT INTO admin_audit(id,actor,action,subject) SELECT ?,?,?,? WHERE changes()=1",crypto.randomUUID(),actor,"flag:"+t.kind+":"+t.outcome,t.id));
   ops.push(q("INSERT INTO admin_audit(id,actor,action,subject) SELECT ?,?,?,? WHERE changes()=1",crypto.randomUUID(),t.agent,"prior:"+t.outcome,next));
   if(t.round==="match")ops.push(q("UPDATE member_profiles SET visibility='hidden',permits_invites=0 WHERE member_id=? AND changes()=1",t.applicant));
   const [change]=await env.DB.batch(ops);
   if(!change.meta.changes)throw new ApiError(409,"Refresh your reviews.");
   if(t.kind==="crown")dispatchReplacementNotices({env,waitUntil});
  }
  else if(b.action==="seen")await q("UPDATE review_tasks SET seen=unixepoch() WHERE id=? AND outcome=? AND seen IS NULL",t.id,t.outcome).run();
  else throw new ApiError(403,"Action unavailable.");
  return reply({ok:true});
 }catch(e){return responseError(e)}
}