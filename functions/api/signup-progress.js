import {agentReleaseEnv} from "../_lib/agent-release-config.js";
import {ApiError,bodyJson,responseError} from "../_lib/auth.js";
import {sameOrigin} from "../_lib/telegram-web-session.js";
import {memberSession} from "../_lib/member.js";
import {founderAccess} from "../_lib/founder-access.js";
import {progress,remember,storeAge} from "../_lib/signup-progress.js";
const reply=data=>Response.json(data,{headers:{"cache-control":"private, no-store","vary":"Cookie, Authorization"}});
async function report(env){
 const rows=async(db,s)=>(await db.prepare(s).bind().all()).results;
 const [members,entries,orders,agents,mail]=await Promise.all([
 rows(env.DB,`SELECT m.id AS ref,substr(m.id,-8) AS code,p.public_name AS name,m.created_at AS joined, m.adult_assurance_status AS age,
 p.age_years IS NOT NULL AS declared,m.telegram_user_id IS NOT NULL AS linked, j.purpose,j.updated,j.reminder_at AS reminded,
 (SELECT state FROM manual_age_reviews r WHERE r.member_id=m.id ORDER BY r.submitted DESC LIMIT 1) AS review,
 a.display_name AS agent,(SELECT count(*) FROM staged_intro_paystack_orders i WHERE i.payer_id=m.id AND (i.state='review' OR (i.state IN ('pending','created','initializing') AND i.expires_ms<unixepoch()*1000))) ${agentReleaseEnv(env,"EMORVA_PAYSTACK_INTRO_MANUAL_SCHEMA")==="ready"?"+(SELECT count(*) FROM staged_intro_manual_orders i WHERE i.payer_id=m.id AND (i.state='review' OR (i.state IN ('pending','created','initializing') AND i.expires_ms<unixepoch()*1000)))":""} AS introIssues
 FROM members m LEFT JOIN member_profiles p ON p.member_id=m.id LEFT JOIN signup_progress j ON j.member_id=m.id
 LEFT JOIN referral_credit_members l ON l.member_id=m.id LEFT JOIN agent_signup_provenance s ON s.member_id=m.id
 LEFT JOIN staged_agent_applications a ON a.member_id=coalesce(s.agent_id,l.agent_id)
 WHERE m.status IN ('pending','active') AND NOT EXISTS(SELECT 1 FROM staged_founder_roles f WHERE f.member_id=m.id)
 ORDER BY m.created_at DESC LIMIT 500`),
 rows(env.CROWN_BUILD_WAVE_DB,"SELECT member_id,display_name,approved_ms,withdrawn_ms FROM crown_entries WHERE round_id=(SELECT id FROM crown_rounds WHERE enabled=1 ORDER BY opens_ms DESC LIMIT 1)"),
 rows(env.CROWN_BUILD_WAVE_DB,"SELECT buyer,state,created_ms FROM crown_live_orders WHERE state NOT IN ('success','refunded') ORDER BY created_ms DESC LIMIT 500"),
 rows(env.DB,`SELECT a.display_name AS name,count(DISTINCT r.member_id) AS signups,EXISTS(SELECT 1 FROM staged_paystack_agent_verified v WHERE v.agent_id=a.member_id) AS payout FROM staged_agent_applications a LEFT JOIN referral_credit_members r ON r.agent_id=a.member_id WHERE a.state='approved' GROUP BY a.member_id`),
 rows(env.DB,"SELECT count(*) AS delivered FROM member_notices WHERE sent IS NOT NULL")
 ]);
 const byId=new Map(entries.map(e=>[e.member_id,e]));
 return {agents,delivered:mail[0].delivered,members:members.map(({ref,...m})=>{
  const e=byId.get(ref),order=orders.find(o=>o.buyer===ref);
  return {...m,name:m.name||e?.display_name||"Member "+m.code,crown:e?(e.withdrawn_ms?"Closed":e.approved_ms?"Published":"Submitted"):m.purpose==="contest"?(m.updated<Date.now()/1000-86400?"Incomplete 24h+":"Started"):null,
  payment:order?.state||(m.introIssues?"Introduction review":null),hasProfile:!!m.name};
 })};
}
export async function onRequestGet({request,env}){
 try{
  if(new URL(request.url).searchParams.has("founder")){
   if(!(await founderAccess(request,env))?.memberId)throw new ApiError(403,"Founder sign-in required.");
   return reply(await report(env));
  }
  return reply(await progress(env,(await memberSession(request,env)).id));
 }catch(e){return responseError(e)}
}
export async function onRequestPost({request,env}){
 try{
  sameOrigin(request);
  const m=await memberSession(request,env),b=await bodyJson(request,800);
  if(b.unsubscribe===true)await env.DB.prepare("UPDATE signup_progress SET consent_at=NULL,email_box=NULL WHERE member_id=?").bind(m.id).run();
  if(b.age!==undefined)await storeAge(env,m.id,b.age);
  if(b.destination)await remember(env,m.id,b.destination);
  return reply(await progress(env,m.id));
 }catch(e){return responseError(e)}
}
