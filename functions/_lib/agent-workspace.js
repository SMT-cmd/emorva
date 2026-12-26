export const agentWorkspaceSql={
 apply:"INSERT INTO staged_agent_applications(member_id,display_name) SELECT id,? FROM members WHERE id=? AND status IN ('pending','active') ON CONFLICT(member_id) DO NOTHING",
 // Approved application names are immutable. Reserve an available named
 // route at application insertion, atomically against pending/approved names
 // and already consented public slugs. Competing requests cannot steal a link.
 applyNamed:`INSERT INTO staged_agent_applications(member_id,display_name)
 SELECT id,?1 FROM members WHERE id=?2 AND status IN ('pending','active')
 AND NOT EXISTS(SELECT 1 FROM staged_agent_applications p WHERE p.member_id<>?2 AND p.state IN ('pending','approved') AND lower(replace(trim(p.display_name),' ','-'))=?3)
 AND NOT EXISTS(SELECT 1 FROM agent_public_slugs s WHERE s.agent_id<>?2 AND s.slug=?3)
 ON CONFLICT(member_id) DO NOTHING`,
 approve:"UPDATE staged_agent_applications SET state='approved',referral_code=?,decided_by=?,decided_at=datetime('now') WHERE member_id=? AND state='pending' AND EXISTS(SELECT 1 FROM staged_founder_roles WHERE member_id=?)",
 decline:"UPDATE staged_agent_applications SET state='declined',decided_by=?,decided_at=datetime('now') WHERE member_id=? AND state='pending' AND EXISTS(SELECT 1 FROM staged_founder_roles WHERE member_id=?)",
 chooseAgent:"INSERT INTO referral_credit_members(member_id,agent_id) SELECT m.id,a.agent_id FROM members m CROSS JOIN referral_credit_agents a WHERE m.id=? AND m.status IN ('pending','active') AND a.referral_code=? AND a.state='active' AND m.id<>a.agent_id ON CONFLICT(member_id) DO NOTHING",
 directory:"SELECT a.referral_code,p.display_name FROM referral_credit_agents a JOIN staged_agent_applications p ON p.member_id=a.agent_id WHERE a.state='active' AND p.state='approved' ORDER BY p.display_name,a.referral_code LIMIT 100"
};
export function makeAgentReferral(){
 return Array.from(crypto.getRandomValues(new Uint8Array(18)), b=>b.toString(16).padStart(2,"0")).join("");
}
