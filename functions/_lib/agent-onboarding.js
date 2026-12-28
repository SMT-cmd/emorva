import {namedRecruitmentEnabled,recruitAgentEligibleSql,recruiterSlugSql,recruiterSourceSql,platformRecruiterSlug,validRecruitmentSlug} from "./agent-recruitment-links.js";
import {agentReleaseEnv} from "./agent-release-config.js";
import {validPublicAgentSlug} from "../../shared/agent-public-slug.js";
const codePattern=/^[A-Za-z0-9_-]{3,65}$/;
export const validAgentOnboardingCode=code=>typeof code==="string"&&codePattern.test(code);

// This statement must run immediately after the new member INSERT, in the same D1 batch.
// Retrying a signup or opening an onboarding link on an existing account never changes its agent.
export function newMemberAgentBinding(env,memberId,code){
 if(env.WEBSITE_AGENT_WORKSPACE_ENABLED!=="true"||!validAgentOnboardingCode(code))return null;
 return env.DB.prepare(`
  INSERT INTO referral_credit_members(member_id,agent_id)
  SELECT m.id,a.agent_id FROM members m JOIN referral_credit_agents a ON a.referral_code=?
  JOIN members agent ON agent.id=a.agent_id
  WHERE changes()=1 AND m.id=? AND a.state='active' AND agent.status IN ('active','pending')
   AND m.id<>a.agent_id AND EXISTS(SELECT 1 FROM staged_agent_applications x WHERE x.member_id=a.agent_id AND x.state='approved')
  ON CONFLICT(member_id) DO NOTHING
 `).bind(code,memberId);
}


// A named recruiter still has to be eligible at the moment of new member
// creation; the slug, code and collision state must all agree.
export function newNamedMemberAgentBinding(env,memberId,code,slug){
 if(!namedRecruitmentEnabled(env)||!validAgentOnboardingCode(code)||!validRecruitmentSlug(slug))return null;
 if(slug===platformRecruiterSlug)return env.DB.prepare(`INSERT INTO referral_credit_members(member_id,agent_id) SELECT ?1,a.agent_id ${recruiterSourceSql(env)} AND a.referral_code=?2 AND a.agent_id<>?1 AND changes()=1 AND EXISTS(SELECT 1 FROM members target WHERE target.id=?1) AND EXISTS(SELECT 1 FROM staged_founder_roles f WHERE f.member_id=a.agent_id) AND (SELECT count(*) ${recruiterSourceSql(env)} AND EXISTS(SELECT 1 FROM staged_founder_roles f WHERE f.member_id=a.agent_id))=1 ON CONFLICT(member_id) DO NOTHING`).bind(memberId,code);
 return env.DB.prepare(`INSERT INTO referral_credit_members(member_id,agent_id)
 SELECT ?1,a.agent_id ${recruiterSourceSql(env)}
 AND a.referral_code=?2 AND ${recruiterSlugSql}=?3 AND a.agent_id<>?1
 AND changes()=1 AND EXISTS(SELECT 1 FROM members target WHERE target.id=?1)
 AND NOT EXISTS(SELECT 1 FROM agent_public_slugs s WHERE s.slug=?3 AND s.agent_id<>a.agent_id)
 AND (SELECT count(*) ${recruiterSourceSql(env)} AND ${recruiterSlugSql}=?3)=1
 ON CONFLICT(member_id) DO NOTHING`).bind(memberId,code,slug);
}

export const agentSignupProvenanceEnabled=env=>
 env.WEBSITE_AGENT_WORKSPACE_ENABLED==="true" &&
 agentReleaseEnv(env,"AGENT_SIGNUP_PROVENANCE_SCHEMA")==="ready" &&
 agentReleaseEnv(env,"AGENT_SIGNUP_PROVENANCE")==="approved";

// Run immediately after the reviewed first-signup agent binding in the same
// batch. changes()=1 means the association was actually created by that
// first member insertion; a login, replay or later choice cannot be inferred.
export function newMemberAgentProvenance(env,memberId,code,consent){
 if(!agentSignupProvenanceEnabled(env)||!validAgentOnboardingCode(code)||consent!==true)return null;
 return env.DB.prepare(`
   INSERT INTO agent_signup_provenance(member_id,agent_id,consent_version,source)
   SELECT l.member_id,l.agent_id,1,'verified_email_signup'
   FROM referral_credit_members l JOIN referral_credit_agents a ON a.agent_id=l.agent_id
   JOIN staged_agent_applications p ON p.member_id=a.agent_id JOIN members m ON m.id=a.agent_id
   WHERE changes()=1 AND l.member_id=? AND a.referral_code=? AND
   (EXISTS(SELECT 1 FROM website_verified_credit_agents v WHERE v.agent_id=a.agent_id)${namedRecruitmentEnabled(env)?' OR ('+recruitAgentEligibleSql(env)+')':''})
   ON CONFLICT(member_id) DO NOTHING
 `).bind(memberId,code);
}

// Branded referral attribution is deliberately separate from legacy token links.
// Only a verified email signup confirmation, explicit consent and a genuinely new
// member insertion may create the pair. No login/replay can reassign an account.
export function newBrandedMemberAgentBinding(env,memberId,slug,consent){
 if(!agentSignupProvenanceEnabled(env)||agentReleaseEnv(env,"AGENT_PUBLIC_SLUG_SCHEMA")!=="ready"||agentReleaseEnv(env,"AGENT_PUBLIC_PAGES")!=="approved"||!validPublicAgentSlug(slug)||consent!==true)return null;
 return env.DB.prepare(`
  INSERT INTO referral_credit_members(member_id,agent_id)
  SELECT m.id,v.agent_id FROM members m CROSS JOIN website_verified_credit_agents v
  JOIN members agent ON agent.id=v.agent_id JOIN agent_public_slugs s ON s.agent_id=v.agent_id
  JOIN agent_onboarding_aliases a ON a.agent_id=v.agent_id
  WHERE changes()=1 AND m.id=? AND s.slug=? AND agent.status='active' AND m.id<>v.agent_id
  ON CONFLICT(member_id) DO NOTHING
 `).bind(memberId,slug);
}
export function newBrandedMemberAgentProvenance(env,memberId,slug){
 return env.DB.prepare(`
 INSERT INTO agent_signup_provenance(member_id,agent_id,consent_version,source)
 SELECT l.member_id,l.agent_id,1,'verified_email_signup'
 FROM referral_credit_members l JOIN agent_public_slugs s ON s.agent_id=l.agent_id
 WHERE changes()=1 AND l.member_id=? AND s.slug=?
 ON CONFLICT(member_id) DO NOTHING
 `).bind(memberId,slug);
}
