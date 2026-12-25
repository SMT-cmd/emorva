-- Approved, verified-account recruiters may request settlement setup without
-- enabling their own adult matchmaking profile. A founder must still review
-- the independent KYC evidence and match a verified provider subaccount.
CREATE VIEW IF NOT EXISTS staged_agent_payout_eligible AS
 SELECT a.agent_id
 FROM referral_credit_agents a JOIN staged_agent_applications p ON p.member_id=a.agent_id
 JOIN members m ON m.id=a.agent_id
 WHERE a.state='active' AND p.state='approved' AND m.status IN ('pending','active')
 AND m.adult_assurance_status<>'failed' AND m.identity_status<>'rejected'
 AND (EXISTS(SELECT 1 FROM email_member_identities i WHERE i.member_id=m.id)
  OR m.telegram_user_id IS NOT NULL OR (m.status='active' AND m.adult_assurance_status='passed'));
DROP TRIGGER staged_paystack_agent_request_eligible;
CREATE TRIGGER staged_paystack_agent_request_eligible BEFORE INSERT ON staged_paystack_agent_requests WHEN
 NOT EXISTS(SELECT 1 FROM staged_agent_payout_eligible WHERE agent_id=NEW.agent_id) OR NEW.withdrawn_at IS NOT NULL
 BEGIN SELECT RAISE(ABORT,'approved recruiter account required'); END;
DROP TRIGGER staged_paystack_agent_binding_eligible;
CREATE TRIGGER staged_paystack_agent_binding_eligible BEFORE INSERT ON staged_paystack_agent_bindings WHEN
 NEW.revoked_at IS NOT NULL OR NOT EXISTS(
 SELECT 1 FROM staged_paystack_agent_requests r JOIN staged_agent_payout_eligible e ON e.agent_id=r.agent_id
 WHERE r.id=NEW.request_id AND r.agent_id=NEW.agent_id AND r.withdrawn_at IS NULL)
 OR NOT EXISTS(SELECT 1 FROM staged_founder_roles f JOIN members m ON m.id=f.member_id
 WHERE f.member_id=NEW.approved_by AND m.status IN ('active','pending') AND
 (m.status='active' OR EXISTS(SELECT 1 FROM email_member_identities i WHERE i.member_id=m.id)))
 BEGIN SELECT RAISE(ABORT,'payout binding is not eligible'); END;
DROP VIEW staged_paystack_agent_verified;
CREATE VIEW staged_paystack_agent_verified AS SELECT b.agent_id,b.subaccount,r.beneficiary_name,r.bank_name,r.last_four
 FROM staged_paystack_agent_bindings b JOIN staged_paystack_agent_requests r ON r.id=b.request_id
 JOIN staged_agent_payout_eligible e ON e.agent_id=b.agent_id
 WHERE b.revoked_at IS NULL AND r.withdrawn_at IS NULL;
-- Candidate provisioning records are NOT verified payout bindings.
-- No full account number is retained; a keyed fingerprint prevents duplicate
-- attempts while preserving the masked request and provider audit reference.
CREATE TABLE staged_paystack_agent_provisioning(
 request_id TEXT PRIMARY KEY REFERENCES staged_paystack_agent_requests(id),
 agent_id TEXT NOT NULL REFERENCES members(id),
 bank_code TEXT NOT NULL CHECK(length(bank_code) BETWEEN 2 AND 12),
 account_fingerprint TEXT NOT NULL UNIQUE CHECK(length(account_fingerprint)=64),
 state TEXT NOT NULL CHECK(state IN ('creating','candidate','review')),
 candidate_subaccount TEXT UNIQUE CHECK(candidate_subaccount IS NULL OR substr(candidate_subaccount,1,5)='ACCT_'),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CHECK((state='candidate' AND candidate_subaccount IS NOT NULL) OR (state<>'candidate' AND candidate_subaccount IS NULL))
);
CREATE TRIGGER staged_paystack_agent_provisioning_guard BEFORE INSERT ON staged_paystack_agent_provisioning WHEN
 NEW.state<>'creating' OR NOT EXISTS(SELECT 1 FROM staged_paystack_agent_requests r JOIN staged_agent_payout_eligible e ON e.agent_id=r.agent_id
 WHERE r.id=NEW.request_id AND r.agent_id=NEW.agent_id AND r.withdrawn_at IS NULL)
 BEGIN SELECT RAISE(ABORT,'agent provisioning unavailable'); END;
CREATE TRIGGER staged_paystack_agent_provisioning_immutable BEFORE UPDATE ON staged_paystack_agent_provisioning WHEN
 NEW.request_id<>OLD.request_id OR NEW.agent_id<>OLD.agent_id OR NEW.bank_code<>OLD.bank_code OR NEW.account_fingerprint<>OLD.account_fingerprint
 OR NEW.created_at<>OLD.created_at OR OLD.state<>'creating' OR NEW.state NOT IN ('candidate','review')
 BEGIN SELECT RAISE(ABORT,'agent provisioning audit is immutable'); END;
CREATE TRIGGER staged_paystack_agent_provisioning_no_delete BEFORE DELETE ON staged_paystack_agent_provisioning
 BEGIN SELECT RAISE(ABORT,'agent provisioning audit is immutable'); END;
