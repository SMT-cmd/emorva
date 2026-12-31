import {validPublicAgentSlug} from "../../shared/agent-public-slug.js";
import {agentReleaseEnv} from "./agent-release-config.js";
const onboardingLinkHeaders={"cache-control":"no-store","referrer-policy":"no-referrer","x-robots-tag":"noindex, nofollow","x-content-type-options":"nosniff"};
const validAgentOnboardingCode=code=>typeof code==="string"&&/^[A-Za-z0-9_-]{3,65}$/.test(code);

// Recruitment-only eligibility. This is purposely NOT a substitute for
// website_verified_credit_agents: it grants no matchmaking, private roster,
// payment, credit, payout or identity-verification privilege.
export const recruitAgentEligibleSql=env=>`a.state='active' AND p.state='approved'
 AND m.status IN ('pending','active') AND (m.adult_assurance_status<>'failed'${agentReleaseEnv(env,"AGENT_RECRUITMENT_CLEARANCES")==="approved"?` OR EXISTS(SELECT 1 FROM agent_recruitment_clearances c JOIN staged_founder_roles f ON f.member_id=c.granted_by WHERE c.member_id=a.agent_id AND c.revoked_at IS NULL AND c.scope='named-recruitment-only' AND c.attestation='founder-physical-verification')`:""}) AND m.identity_status<>'rejected'
 AND (EXISTS(SELECT 1 FROM email_member_identities i WHERE i.member_id=m.id)
      OR m.telegram_user_id IS NOT NULL
      OR EXISTS(SELECT 1 FROM website_verified_credit_agents v WHERE v.agent_id=a.agent_id))`;
export const namedRecruitmentEnabled=env=>!!env&&env.WEBSITE_AGENT_WORKSPACE_ENABLED==="true"&&agentReleaseEnv(env,"AGENT_PUBLIC_SLUG_SCHEMA")==="ready"&&agentReleaseEnv(env,"AGENT_PUBLIC_PAGES")==="approved";
export const platformRecruiterSlug="emorva-network";
export const validRecruitmentSlug=value=>value===platformRecruiterSlug||validPublicAgentSlug(value);
export const recruiterSlugSql="lower(replace(trim(p.display_name),' ','-'))";
export const recruiterSourceSql=env=>`FROM referral_credit_agents a JOIN staged_agent_applications p ON p.member_id=a.agent_id
 JOIN members m ON m.id=a.agent_id WHERE ${recruitAgentEligibleSql(env)}`;
export async function recruiterByName(env,slug){
 if(!namedRecruitmentEnabled(env)||!validRecruitmentSlug(slug))return null;
 if(slug===platformRecruiterSlug){
  const q=await env.DB.prepare(`SELECT a.agent_id AS agentId,a.referral_code AS code ${recruiterSourceSql(env)} AND EXISTS(SELECT 1 FROM staged_founder_roles f WHERE f.member_id=a.agent_id) LIMIT 2`).bind().all();
  return q.results.length===1&&validAgentOnboardingCode(q.results[0].code)?q.results[0]:null;
 }
 const q=await env.DB.prepare(`SELECT a.agent_id AS agentId,a.referral_code AS code ${recruiterSourceSql(env)}
 AND ${recruiterSlugSql}=?1 AND NOT EXISTS(SELECT 1 FROM agent_public_slugs s WHERE s.slug=?1 AND s.agent_id<>a.agent_id) LIMIT 2`).bind(slug).all();
 return q.results.length===1&&validAgentOnboardingCode(q.results[0].code)?q.results[0]:null;
}
export async function agentRecruitmentName(env,id){
 if(!namedRecruitmentEnabled(env))return null;
 const platform=await recruiterByName(env,platformRecruiterSlug);
 if(platform?.agentId===id)return platformRecruiterSlug;
 const row=await env.DB.prepare(`SELECT ${recruiterSlugSql} AS slug ${recruiterSourceSql(env)} AND a.agent_id=?`).bind(id).first();
 if(!validPublicAgentSlug(row?.slug))return null;
 const resolved=await recruiterByName(env,row.slug);
 return resolved?.agentId===id?row.slug:null;
}
export async function namedRecruitmentResponse({env,request},slug,crownLanding=false){
 if(!["GET","HEAD"].includes(request.method)||!validRecruitmentSlug(slug))return null;
 let recruiter;try{recruiter=await recruiterByName(env,slug);}catch{return null;}
 if(!recruiter)return null;
 if(crownLanding)return new Response(null,{status:302,headers:{...onboardingLinkHeaders,location:"/crown?agentInvite="+slug}});
 const params=new URL(request.url).searchParams;
 const next=params.getAll("return").length===1&&params.get("return")==="/crown";
 const mode=params.getAll("mode").length===1&&params.get("mode")==="login"?"login":"signup";
 return new Response(null,{status:302,headers:{...onboardingLinkHeaders,location:"/sign-in/email?join="+encodeURIComponent(recruiter.code)+"&mode="+mode+"&agentInvite="+slug+(next?"&return=%2Fcrown":"")}});
}
