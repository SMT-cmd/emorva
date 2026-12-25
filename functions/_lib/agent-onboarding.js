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
   FROM referral_credit_members l JOIN website_verified_credit_agents a ON a.agent_id=l.agent_id
   WHERE changes()=1 AND l.member_id=? AND a.referral_code=?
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
