-- Recruitment access is distinct from an agent's personal adult-member access
-- or payment eligibility. Approved signed-in recruiters can own a network;
-- search still requires independently age-verified participating members.
-- Do not broaden website_verified_credit_agents or payment/payout views.
DROP VIEW IF EXISTS staged_agent_network_assignments;
CREATE VIEW staged_agent_network_assignments AS
 SELECT l.member_id,l.agent_id FROM referral_credit_members l
 JOIN referral_credit_agents a ON a.agent_id=l.agent_id AND a.state='active'
 JOIN staged_agent_applications p ON p.member_id=a.agent_id AND p.state='approved'
 JOIN members m ON m.id=a.agent_id AND m.status IN ('active','pending')
 WHERE m.adult_assurance_status<>'failed' AND m.identity_status<>'rejected'
   AND (EXISTS(SELECT 1 FROM email_member_identities i WHERE i.member_id=m.id)
    OR m.telegram_user_id IS NOT NULL
    OR EXISTS(SELECT 1 FROM website_verified_credit_agents v WHERE v.agent_id=a.agent_id));
