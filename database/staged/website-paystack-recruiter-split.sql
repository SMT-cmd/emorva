-- Direct Paystack uses provider-verified recruiter bindings, independent of
-- the recruiter’s own personal discovery status. Both participants still
-- require consent, adult verification, active accounts and valid contacts.
CREATE VIEW staged_intro_paystack_split_eligible AS
 SELECT q.*,la.agent_id AS requester_agent,lb.agent_id AS recipient_agent,
 va.subaccount AS requester_subaccount,CASE WHEN la.agent_id=lb.agent_id THEN NULL ELSE vb.subaccount END AS recipient_subaccount
 FROM staged_intro_build_wave_eligible q
 JOIN introduction_requests i ON i.id=q.id
 JOIN referral_credit_members la ON la.member_id=q.requester_id
 JOIN referral_credit_members lb ON lb.member_id=i.recipient_id
 JOIN staged_paystack_agent_verified va ON va.agent_id=la.agent_id
 JOIN staged_paystack_agent_verified vb ON vb.agent_id=lb.agent_id
 WHERE la.agent_id=lb.agent_id OR va.subaccount<>vb.subaccount;
DROP TRIGGER staged_intro_paystack_reservation_guard;
CREATE TRIGGER IF NOT EXISTS staged_intro_paystack_reservation_guard
BEFORE INSERT ON staged_intro_paystack_orders
WHEN EXISTS(SELECT 1 FROM staged_intro_build_wave_orders WHERE connection_id=NEW.connection_id)
 OR NOT EXISTS(SELECT 1 FROM staged_intro_paystack_split_eligible q JOIN staged_intro_cash_pricing_versions v ON v.id=NEW.pricing_version
 WHERE q.id=NEW.connection_id AND q.requester_id=NEW.payer_id AND q.requester_agent=NEW.requester_agent AND q.recipient_agent=NEW.recipient_agent
  AND q.requester_subaccount=NEW.requester_subaccount AND q.recipient_subaccount IS NEW.recipient_subaccount
 AND EXISTS(SELECT 1 FROM json_each(v.intents_json) WHERE value=q.intent_id)
 AND ((NEW.split_kind='same_agent' AND NEW.amount_minor=v.same_total_minor AND NEW.requester_agent_amount_minor=v.same_agent_minor AND NEW.recipient_agent_amount_minor=0)
 OR (NEW.split_kind='cross_agent' AND NEW.amount_minor=v.cross_total_minor AND NEW.requester_agent_amount_minor=v.cross_requester_minor AND NEW.recipient_agent_amount_minor=v.cross_recipient_minor)))
BEGIN SELECT RAISE(ABORT,'Introduction payment unavailable'); END;
DROP TRIGGER staged_intro_paystack_release_gate;
CREATE TRIGGER IF NOT EXISTS staged_intro_paystack_release_gate
BEFORE UPDATE OF released_at ON staged_intro_paystack_orders
WHEN NEW.released_at IS NOT NULL AND OLD.released_at IS NULL AND
 (NEW.state<>'success' OR NEW.invalidated<>0 OR NEW.provider_transaction_id IS NULL OR
 NEW.paid_ms<NEW.created_ms OR NEW.paid_ms>=NEW.expires_ms OR NEW.verified_ms<NEW.paid_ms OR
 NOT EXISTS(SELECT 1 FROM staged_intro_paystack_split_eligible q WHERE q.id=NEW.connection_id
 AND q.requester_id=NEW.payer_id AND q.requester_agent=NEW.requester_agent AND q.recipient_agent=NEW.recipient_agent AND q.requester_subaccount=NEW.requester_subaccount AND q.recipient_subaccount IS NEW.recipient_subaccount))
BEGIN SELECT RAISE(ABORT,'Introduction no longer eligible'); END;
