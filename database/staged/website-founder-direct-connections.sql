-- Apply after website-paystack-introductions and email-web-session.
-- Operator-reviewed identity mapping; never derive a privilege from a public name or email.
CREATE TABLE IF NOT EXISTS staged_intro_direct_founder_entitlements(
 member_id TEXT PRIMARY KEY REFERENCES members(id) ON DELETE RESTRICT,
 provider_subject TEXT NOT NULL UNIQUE,
 approved_by TEXT NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
 approval_reference TEXT NOT NULL CHECK(length(approval_reference) BETWEEN 8 AND 160),
 approved_at TEXT NOT NULL DEFAULT(datetime('now')),
 revoked_at TEXT
);
CREATE TRIGGER IF NOT EXISTS staged_intro_direct_founder_entitlement_proof
BEFORE INSERT ON staged_intro_direct_founder_entitlements
WHEN NEW.revoked_at IS NOT NULL OR NOT EXISTS(
 SELECT 1 FROM email_member_identities e JOIN members m ON m.id=e.member_id AND m.status IN ('active','pending')
 JOIN staged_founder_roles f ON f.member_id=NEW.approved_by
 JOIN email_member_identities approver ON approver.member_id=f.member_id
 WHERE e.member_id=NEW.member_id AND e.provider_subject=NEW.provider_subject
)
BEGIN SELECT RAISE(ABORT,'verified founder identity required'); END;
CREATE TRIGGER IF NOT EXISTS staged_intro_direct_founder_entitlement_immutable
BEFORE UPDATE ON staged_intro_direct_founder_entitlements
WHEN NEW.member_id<>OLD.member_id OR NEW.provider_subject<>OLD.provider_subject
 OR NEW.approved_by<>OLD.approved_by OR NEW.approval_reference<>OLD.approval_reference OR NEW.approved_at<>OLD.approved_at
 OR OLD.revoked_at IS NOT NULL OR NEW.revoked_at IS NULL
BEGIN SELECT RAISE(ABORT,'complimentary entitlement is immutable except revocation'); END;
CREATE TRIGGER IF NOT EXISTS staged_intro_direct_founder_entitlement_no_delete
BEFORE DELETE ON staged_intro_direct_founder_entitlements
BEGIN SELECT RAISE(ABORT,'complimentary entitlement is append-only'); END;

CREATE TABLE IF NOT EXISTS staged_intro_direct_founder_releases(
 connection_id TEXT PRIMARY KEY REFERENCES staged_intro_exchanges(connection_id) ON DELETE RESTRICT,
 payer_id TEXT NOT NULL REFERENCES staged_intro_direct_founder_entitlements(member_id) ON DELETE RESTRICT,
 released_at TEXT NOT NULL DEFAULT(datetime('now'))
);
CREATE TRIGGER IF NOT EXISTS staged_intro_direct_founder_release_proof
BEFORE INSERT ON staged_intro_direct_founder_releases
WHEN NOT EXISTS(SELECT 1 FROM staged_intro_build_wave_eligible q
 JOIN staged_intro_direct_founder_entitlements e ON e.member_id=q.requester_id AND e.revoked_at IS NULL
 JOIN email_member_identities v ON v.member_id=e.member_id AND v.provider_subject=e.provider_subject
 JOIN staged_founder_roles f ON f.member_id=e.approved_by
 JOIN members m ON m.id=e.member_id AND m.status='active' AND m.adult_assurance_status='passed'
 WHERE q.id=NEW.connection_id AND q.requester_id=NEW.payer_id
 AND q.intent_id IN ('friends','activity','jog','gym','study','gaming','casual','serious','private','marriage','travel','event','creator'))
 OR EXISTS(SELECT 1 FROM staged_intro_build_wave_orders o WHERE o.connection_id=NEW.connection_id)
 OR EXISTS(SELECT 1 FROM staged_intro_paystack_orders o WHERE o.connection_id=NEW.connection_id)
 OR EXISTS(SELECT 1 FROM staged_web_connection_spends o WHERE o.connection_id=NEW.connection_id)
BEGIN SELECT RAISE(ABORT,'founder introduction unavailable'); END;
CREATE TRIGGER IF NOT EXISTS staged_intro_direct_founder_release_complete
AFTER INSERT ON staged_intro_direct_founder_releases
BEGIN UPDATE introduction_requests SET state='completed',completed_at=datetime('now')
 WHERE id=NEW.connection_id AND state='pending_payment'; END;
CREATE TRIGGER IF NOT EXISTS staged_intro_direct_founder_release_no_update
BEFORE UPDATE ON staged_intro_direct_founder_releases
BEGIN SELECT RAISE(ABORT,'complimentary receipt is append-only'); END;
CREATE TRIGGER IF NOT EXISTS staged_intro_direct_founder_release_no_delete
BEFORE DELETE ON staged_intro_direct_founder_releases
BEGIN SELECT RAISE(ABORT,'complimentary receipt is append-only'); END;
CREATE TRIGGER IF NOT EXISTS staged_intro_direct_founder_no_paystack
BEFORE INSERT ON staged_intro_paystack_orders
WHEN EXISTS(SELECT 1 FROM staged_intro_direct_founder_releases r WHERE r.connection_id=NEW.connection_id)
 OR EXISTS(SELECT 1 FROM staged_intro_direct_founder_entitlements e
 JOIN email_member_identities v ON v.member_id=e.member_id AND v.provider_subject=e.provider_subject
 JOIN staged_founder_roles f ON f.member_id=e.approved_by
 JOIN members m ON m.id=e.member_id AND m.status='active' AND m.adult_assurance_status='passed'
 WHERE e.member_id=NEW.payer_id AND e.revoked_at IS NULL)
BEGIN SELECT RAISE(ABORT,'invalid complimentary or parallel introduction'); END;
CREATE TRIGGER IF NOT EXISTS staged_intro_direct_founder_no_bw
BEFORE INSERT ON staged_intro_build_wave_orders
WHEN EXISTS(SELECT 1 FROM staged_intro_direct_founder_releases r WHERE r.connection_id=NEW.connection_id)
BEGIN SELECT RAISE(ABORT,'no parallel introduction'); END;
CREATE TRIGGER IF NOT EXISTS staged_intro_direct_founder_no_credit
BEFORE INSERT ON staged_web_connection_spends
WHEN EXISTS(SELECT 1 FROM staged_intro_direct_founder_releases r WHERE r.connection_id=NEW.connection_id)
BEGIN SELECT RAISE(ABORT,'no parallel introduction'); END;
