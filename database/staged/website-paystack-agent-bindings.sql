-- Requires the agent application and founder role schemas. No bank account number stored.
CREATE TABLE staged_paystack_agent_requests(
 id TEXT PRIMARY KEY, agent_id TEXT NOT NULL REFERENCES members(id),
 beneficiary_name TEXT NOT NULL CHECK(length(beneficiary_name) BETWEEN 3 AND 120),
 bank_name TEXT NOT NULL CHECK(length(bank_name) BETWEEN 2 AND 120),
 last_four TEXT NOT NULL CHECK(length(last_four)=4 AND last_four NOT GLOB '*[^0-9]*'),
 consent_version TEXT NOT NULL CHECK(consent_version='agent-payout-v1'),
 consent_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, withdrawn_at TEXT
);
CREATE UNIQUE INDEX staged_paystack_agent_current_request ON staged_paystack_agent_requests(agent_id) WHERE withdrawn_at IS NULL;
CREATE TRIGGER staged_paystack_agent_request_eligible BEFORE INSERT ON staged_paystack_agent_requests WHEN
 NOT EXISTS(SELECT 1 FROM staged_agent_applications a JOIN members m ON m.id=a.member_id WHERE a.member_id=NEW.agent_id AND a.state='approved' AND m.status='active' AND m.adult_assurance_status='passed') OR NEW.withdrawn_at IS NOT NULL
 BEGIN SELECT RAISE(ABORT,'approved verified agent required'); END;
CREATE TRIGGER staged_paystack_agent_request_immutable BEFORE UPDATE ON staged_paystack_agent_requests WHEN
 OLD.withdrawn_at IS NOT NULL OR NEW.withdrawn_at IS NULL OR NEW.id<>OLD.id OR NEW.agent_id<>OLD.agent_id OR NEW.beneficiary_name<>OLD.beneficiary_name OR NEW.bank_name<>OLD.bank_name OR NEW.last_four<>OLD.last_four OR NEW.consent_version<>OLD.consent_version OR NEW.consent_at<>OLD.consent_at
 BEGIN SELECT RAISE(ABORT,'payout request is immutable'); END;
CREATE TRIGGER staged_paystack_agent_request_no_delete BEFORE DELETE ON staged_paystack_agent_requests BEGIN SELECT RAISE(ABORT,'payout request is immutable'); END;
CREATE TABLE staged_paystack_agent_bindings(
 request_id TEXT PRIMARY KEY REFERENCES staged_paystack_agent_requests(id), agent_id TEXT NOT NULL REFERENCES members(id),
 subaccount TEXT NOT NULL UNIQUE CHECK(substr(subaccount,1,5)='ACCT_'), merchant TEXT NOT NULL CHECK(merchant='2159180'),
 approved_by TEXT NOT NULL REFERENCES staged_founder_roles(member_id), approval_reference TEXT NOT NULL CHECK(length(approval_reference) BETWEEN 4 AND 100),
 verified_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, revoked_at TEXT
);
CREATE UNIQUE INDEX staged_paystack_agent_active_binding ON staged_paystack_agent_bindings(agent_id) WHERE revoked_at IS NULL;
CREATE TRIGGER staged_paystack_agent_binding_eligible BEFORE INSERT ON staged_paystack_agent_bindings WHEN
 NEW.revoked_at IS NOT NULL OR NOT EXISTS(SELECT 1 FROM staged_paystack_agent_requests r JOIN staged_agent_applications a ON a.member_id=r.agent_id JOIN members m ON m.id=r.agent_id WHERE r.id=NEW.request_id AND r.agent_id=NEW.agent_id AND r.withdrawn_at IS NULL AND a.state='approved' AND m.status='active' AND m.adult_assurance_status='passed') OR NOT EXISTS(SELECT 1 FROM staged_founder_roles f JOIN members m ON m.id=f.member_id WHERE f.member_id=NEW.approved_by AND m.status='active')
 BEGIN SELECT RAISE(ABORT,'payout binding is not eligible'); END;
CREATE TRIGGER staged_paystack_agent_binding_immutable BEFORE UPDATE ON staged_paystack_agent_bindings WHEN
 OLD.revoked_at IS NOT NULL OR NEW.revoked_at IS NULL OR NEW.request_id<>OLD.request_id OR NEW.agent_id<>OLD.agent_id OR NEW.subaccount<>OLD.subaccount OR NEW.merchant<>OLD.merchant OR NEW.approved_by<>OLD.approved_by OR NEW.approval_reference<>OLD.approval_reference OR NEW.verified_at<>OLD.verified_at
 BEGIN SELECT RAISE(ABORT,'payout binding is immutable'); END;
CREATE TRIGGER staged_paystack_agent_binding_no_delete BEFORE DELETE ON staged_paystack_agent_bindings BEGIN SELECT RAISE(ABORT,'payout binding is immutable'); END;
CREATE TRIGGER staged_paystack_agent_request_revokes AFTER UPDATE OF withdrawn_at ON staged_paystack_agent_requests WHEN NEW.withdrawn_at IS NOT NULL
 BEGIN UPDATE staged_paystack_agent_bindings SET revoked_at=NEW.withdrawn_at WHERE request_id=NEW.id AND revoked_at IS NULL; END;
CREATE VIEW staged_paystack_agent_verified AS SELECT b.agent_id,b.subaccount,r.beneficiary_name,r.bank_name,r.last_four
 FROM staged_paystack_agent_bindings b JOIN staged_paystack_agent_requests r ON r.id=b.request_id JOIN staged_agent_applications a ON a.member_id=b.agent_id JOIN members m ON m.id=b.agent_id
 WHERE b.revoked_at IS NULL AND r.withdrawn_at IS NULL AND a.state='approved' AND m.status='active' AND m.adult_assurance_status='passed';
CREATE TRIGGER staged_paystack_agent_binding_invalidates AFTER UPDATE OF revoked_at ON staged_paystack_agent_bindings WHEN NEW.revoked_at IS NOT NULL
 BEGIN UPDATE staged_intro_paystack_orders SET invalidated=1 WHERE (requester_subaccount=NEW.subaccount OR recipient_subaccount=NEW.subaccount) AND released_at IS NULL AND invalidated=0; END;
