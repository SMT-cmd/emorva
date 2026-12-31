import {ApiError,bodyJson,responseError} from "../_lib/auth.js";
import {founderAccess} from "../_lib/founder-access.js";
import {getWebsiteMember} from "../_lib/website-member.js";
import {sameOrigin} from "../_lib/telegram-web-session.js";
import {assigned,eligible} from "../_lib/review-tasks.js";
const headers={"cache-control":"private, no-store","referrer-policy":"no-referrer","cross-origin-resource-policy":"same-origin"};
const reply=data=>Response.json(data,{headers});
export async function onRequestPost({request,env}){
 try{
  sameOrigin(request);
  const b=await bodyJson(request,2048),owner=b.owner===true;
  const actor=owner?(await founderAccess(request,env))?.memberId:(await getWebsiteMember(request,env))?.id;
  if(!actor)throw new ApiError(403,"Please sign in again.");
  const q=(s,...a)=>env.DB.prepare(s).bind(...a);
  if(b.action==="sharing"&&!owner){
   const a=await q(eligible,actor).first();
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
  const scope=owner?" FROM review_tasks t LEFT JOIN website_verified_credit_agents a ON a.agent_id=t.agent WHERE ? IS NOT NULL ":assigned+" WHERE t.agent=? ";
  if(b.action==="list"){
   const rows=await q(`SELECT t.id,t.kind,t.ref,t.round,t.outcome,t.flagged,t.seen,
    CASE WHEN t.actor=t.agent THEN coalesce(a.display_name,'Assigned agent') ELSE 'Founder' END reviewer,
    CASE WHEN t.actor=t.agent THEN 1 ELSE 0 END byAgent,
    (SELECT age FROM manual_age_reviews WHERE id=t.ref AND state='pending') age
    ${scope} AND (t.outcome IN ('approve','decline','passed','retry') OR (t.outcome IS NULL AND t.created>unixepoch()-604800))
    ORDER BY t.seen IS NULL DESC,t.created DESC LIMIT 80`,actor).all();
   if(owner)return reply({rows:rows.results});
   const counts=await q(`SELECT count(*) total,coalesce(sum(mp.gender='male'),0) men,coalesce(sum(mp.gender='female'),0) women
    FROM (${eligible.replace(" AND p.member_id=?"," AND p.agent_id=?")}) e LEFT JOIN member_profiles mp ON mp.member_id=e.member_id`,actor).first();
   const profiles=await q(`SELECT p.public_name name,p.gender,p.age_years age,p.city,p.state_region region,m.adult_assurance_status status
   FROM (${eligible.replace(" AND p.member_id=?"," AND p.agent_id=?")}) e
   JOIN review_sharing s ON s.member_id=e.member_id AND s.agent=e.agent_id
   JOIN member_profiles p ON p.member_id=e.member_id JOIN members m ON m.id=e.member_id LIMIT 200`,actor).all();
   return reply({rows:rows.results,counts,profiles:profiles.results});
  }
  const t=await q("SELECT t.*"+scope+" AND t.id=?",actor,b.id).first();
  if(!t)throw new ApiError(403,"Review unavailable.");
  if(b.action==="portrait"&&t.kind==="crown"&&!t.outcome&&t.created>Date.now()/1000-604800){
   const photo=await env.CROWN_BUILD_WAVE_DB.prepare("SELECT p.jpeg,e.display_name FROM crown_entries e JOIN crown_photos p ON p.photo_key=e.photo_key WHERE e.round_id=? AND e.slug=? AND e.member_id=? AND e.withdrawn_ms IS NULL AND e.approved_ms IS NULL").bind(t.round,t.ref,t.applicant).first();
   if(!photo)throw new ApiError(409,"This entry has changed.");
   await q("INSERT INTO admin_audit(id,actor,action,subject) VALUES(?,?,'crown:view',?)",crypto.randomUUID(),actor,t.id).run();
   let bytes="";
   for(const byte of new Uint8Array(photo.jpeg))bytes+=String.fromCharCode(byte);
   return reply({name:photo.display_name,selfie:"data:image/jpeg;base64,"+btoa(bytes)});
  }
  if(!["approve","decline","passed","retry"].includes(t.outcome)||owner!==(t.actor===t.agent))throw new ApiError(409,"Refresh your reviews.");
  if(owner&&b.action==="flag")await q("UPDATE review_tasks SET flagged=unixepoch(),flag_by=?,seen=unixepoch() WHERE id=?",actor,t.id).run();
  else if(b.action==="seen")await q("UPDATE review_tasks SET seen=unixepoch() WHERE id=?",t.id).run();
  else throw new ApiError(403,"Action unavailable.");
  return reply({ok:true});
 }catch(e){return responseError(e)}
}