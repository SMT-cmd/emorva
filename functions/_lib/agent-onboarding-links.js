import {agentRecruitmentName} from "./agent-recruitment-links.js";
export const onboardingAliasPattern=/^(?:[0-9a-f]{8}|[0-9a-f]{10}|[0-9a-f]{12}|[0-9a-f]{16})$/;
export const onboardingLinkHeaders={
 "cache-control":"no-store",
 "referrer-policy":"no-referrer",
 "x-robots-tag":"noindex, nofollow",
 "x-content-type-options":"nosniff"
};

export const onboardingLinkQuery={
 byAlias:`SELECT a.referral_code FROM agent_onboarding_aliases l
  JOIN website_verified_credit_agents a ON a.agent_id=l.agent_id WHERE l.alias=?`,
 byCode:`SELECT l.alias FROM website_verified_credit_agents a
  JOIN agent_onboarding_aliases l ON l.agent_id=a.agent_id WHERE a.referral_code=?`
};

// Authenticated callers must establish founder access or the member's own identity.
// Approval is not the same as eligibility: keep the existing verified-agent view.
export async function agentOnboardingStatus(env,agentId){
 if(env.WEBSITE_AGENT_WORKSPACE_ENABLED!=="true")return {state:"disabled"};
 const record=await env.DB.prepare(`SELECT p.state AS applicationState,m.status AS memberState,m.adult_assurance_status AS ageAssurance,a.state AS agentState,
   v.referral_code AS verifiedCode FROM staged_agent_applications p JOIN members m ON m.id=p.member_id
   LEFT JOIN referral_credit_agents a ON a.agent_id=p.member_id
   LEFT JOIN website_verified_credit_agents v ON v.agent_id=p.member_id WHERE p.member_id=?`).bind(agentId).first();
 if(!record||record.applicationState!=="approved")return {state:"not-approved"};
 const recruitmentSlug=await agentRecruitmentName(env,agentId);
 if(!recruitmentSlug&&record.agentState==="active"&&["pending","active"].includes(record.memberState)&&record.ageAssurance==="failed")return {state:"age-review-required"};
 if(!record.verifiedCode)return {state:record.agentState==="active"&&record.memberState==="pending"?"verification-required":"unavailable",...(recruitmentSlug?{recruitmentSlug}:{})};
 try{
  const link=await env.DB.prepare(onboardingLinkQuery.byCode).bind(record.verifiedCode).first();
  return link&&onboardingAliasPattern.test(link.alias)?{state:"ready",alias:link.alias,...(recruitmentSlug?{recruitmentSlug}:{})}:{state:"missing-link",...(recruitmentSlug?{recruitmentSlug}:{})};
 }catch{return {state:"service-unavailable"};}
}

// An explicit authenticated request may repair a missing alias only for an
// already eligible agent. It cannot approve an application, activate an account,
// assign a member, replace a working alias or change any financial record.
export async function prepareAgentOnboardingLink(env,agentId){
 const initial=await agentOnboardingStatus(env,agentId);
 if(initial.state!=="missing-link")return initial;
 for(const size of [4,5,6,8]){
  try{
   const alias=Array.from(crypto.getRandomValues(new Uint8Array(size)),b=>b.toString(16).padStart(2,"0")).join("");
   await env.DB.prepare(`INSERT INTO agent_onboarding_aliases(agent_id,alias)
    SELECT agent_id,? FROM website_verified_credit_agents WHERE agent_id=? ON CONFLICT DO NOTHING`).bind(alias,agentId).run();
   const state=await agentOnboardingStatus(env,agentId);
   if(state.state!=="missing-link")return state;
  }catch{return {state:"service-unavailable"};}
 }
 return {state:"service-unavailable"};
}
