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
