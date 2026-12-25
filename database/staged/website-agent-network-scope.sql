-- Additive; apply after Paystack and founder connection schema.
-- First assignment stays fixed. Historical assignments remain unchanged.
CREATE TRIGGER IF NOT EXISTS staged_network_assignment_no_replace
BEFORE INSERT ON referral_credit_members
WHEN EXISTS(SELECT 1 FROM referral_credit_members l WHERE l.member_id=NEW.member_id AND l.agent_id<>NEW.agent_id)
BEGIN SELECT RAISE(ABORT,'Original agent assignment is immutable'); END;
CREATE TRIGGER IF NOT EXISTS staged_network_assignment_no_update
BEFORE UPDATE ON referral_credit_members
WHEN NEW.agent_id<>OLD.agent_id OR NEW.member_id<>OLD.member_id OR NEW.created_at<>OLD.created_at
BEGIN SELECT RAISE(ABORT,'Original agent assignment is immutable'); END;
CREATE TRIGGER IF NOT EXISTS staged_network_assignment_no_delete
BEFORE DELETE ON referral_credit_members
BEGIN SELECT RAISE(ABORT,'Original agent assignment is immutable'); END;
CREATE VIEW IF NOT EXISTS staged_agent_network_assignments AS
 SELECT l.member_id,l.agent_id FROM referral_credit_members l
 JOIN referral_credit_agents a ON a.agent_id=l.agent_id AND a.state='active'
 JOIN staged_agent_applications p ON p.member_id=a.agent_id AND p.state='approved'
 JOIN members m ON m.id=a.agent_id AND m.status='active';
CREATE TABLE IF NOT EXISTS staged_agent_network_scopes(
 connection_id TEXT PRIMARY KEY REFERENCES staged_website_connections(id) ON DELETE RESTRICT,
 search_receipt TEXT NOT NULL REFERENCES search_requests(id) ON DELETE RESTRICT,
 requester_agent TEXT NOT NULL REFERENCES referral_credit_agents(agent_id),
 recipient_agent TEXT NOT NULL REFERENCES referral_credit_agents(agent_id),
 pool TEXT NOT NULL CHECK(pool IN ('own_agent','cross_agent')),
 CHECK((pool='own_agent' AND requester_agent=recipient_agent) OR (pool='cross_agent' AND requester_agent<>recipient_agent))
);
CREATE TRIGGER IF NOT EXISTS staged_agent_network_scope_proof
BEFORE INSERT ON staged_agent_network_scopes
WHEN NOT EXISTS(
 SELECT 1 FROM introduction_requests i
 JOIN search_requests r ON r.id=NEW.search_receipt AND r.member_id=i.requester_id AND r.intent_id=i.intent_id
 JOIN staged_agent_network_assignments a ON a.member_id=i.requester_id AND a.agent_id=NEW.requester_agent
 JOIN staged_agent_network_assignments b ON b.member_id=i.recipient_id AND b.agent_id=NEW.recipient_agent
 WHERE i.id=NEW.connection_id AND i.state='requested' AND julianday(r.created_at)>=julianday('now','-30 minutes')
 AND json_valid(r.results_json) AND json_extract(r.results_json,'$[#-1].networkVersion')=1
 AND json_extract(r.results_json,'$[#-1].searchPool')=NEW.pool
 AND EXISTS(SELECT 1 FROM json_each(r.results_json) WHERE type='text' AND value=i.recipient_id))
BEGIN SELECT RAISE(ABORT,'Invalid agent network scope'); END;
CREATE TRIGGER IF NOT EXISTS staged_agent_network_scope_no_update
BEFORE UPDATE ON staged_agent_network_scopes BEGIN SELECT RAISE(ABORT,'Agent network scope is immutable'); END;
CREATE TRIGGER IF NOT EXISTS staged_agent_network_scope_no_delete
BEFORE DELETE ON staged_agent_network_scopes BEGIN SELECT RAISE(ABORT,'Agent network scope is immutable'); END;
CREATE VIEW IF NOT EXISTS staged_agent_network_scope_valid AS
 SELECT n.*,i.requester_id,i.recipient_id FROM staged_agent_network_scopes n
 JOIN introduction_requests i ON i.id=n.connection_id
 JOIN staged_agent_network_assignments a ON a.member_id=i.requester_id AND a.agent_id=n.requester_agent
 JOIN staged_agent_network_assignments b ON b.member_id=i.recipient_id AND b.agent_id=n.recipient_agent;
-- Existing historical orders without a scope retain their original settlement path.
-- Every newly scoped order must preserve both agent assignments and the approved surcharge.
CREATE TRIGGER IF NOT EXISTS staged_agent_network_paystack_scope
BEFORE INSERT ON staged_intro_paystack_orders
WHEN EXISTS(SELECT 1 FROM staged_agent_network_scopes n WHERE n.connection_id=NEW.connection_id)
 AND NOT EXISTS(SELECT 1 FROM staged_agent_network_scope_valid n
 JOIN staged_intro_cash_pricing_versions v ON v.id=NEW.pricing_version
 WHERE n.connection_id=NEW.connection_id AND n.requester_id=NEW.payer_id
 AND n.requester_agent=NEW.requester_agent AND n.recipient_agent=NEW.recipient_agent
 AND v.cross_total_minor-v.same_total_minor=200000
 AND ((n.pool='own_agent' AND NEW.split_kind='same_agent') OR (n.pool='cross_agent' AND NEW.split_kind='cross_agent')))
BEGIN SELECT RAISE(ABORT,'Agent network pricing mismatch'); END;
CREATE TRIGGER IF NOT EXISTS staged_agent_network_founder_scope
BEFORE INSERT ON staged_intro_direct_founder_releases
WHEN EXISTS(SELECT 1 FROM staged_agent_network_scopes n WHERE n.connection_id=NEW.connection_id)
 AND NOT EXISTS(SELECT 1 FROM staged_agent_network_scope_valid n WHERE n.connection_id=NEW.connection_id AND n.requester_id=NEW.payer_id)
BEGIN SELECT RAISE(ABORT,'Invalid agent network scope'); END;
