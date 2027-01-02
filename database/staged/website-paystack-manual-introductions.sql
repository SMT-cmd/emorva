-- Dedicated Emorva member D1. Enable manual collection only with separate merchant approval.
CREATE VIEW IF NOT EXISTS staged_intro_manual_eligible AS
 SELECT q.*,la.agent_id AS requester_agent,lb.agent_id AS recipient_agent
 FROM staged_intro_build_wave_eligible q
 JOIN introduction_requests i ON i.id=q.id
 JOIN referral_credit_members la ON la.member_id=q.requester_id
 JOIN referral_credit_members lb ON lb.member_id=i.recipient_id
 JOIN staged_agent_payout_eligible a ON a.agent_id=la.agent_id
 JOIN staged_agent_payout_eligible b ON b.agent_id=lb.agent_id;
-- Apply after all website-intro, cash pricing, legacy credit, and BW schema.
-- Direct orders never alter or reinterpret a legacy Build Wave reservation.
CREATE TABLE IF NOT EXISTS staged_intro_manual_orders (
 connection_id TEXT PRIMARY KEY REFERENCES staged_intro_exchanges(connection_id) ON DELETE RESTRICT,
 payer_id TEXT NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
 reference TEXT NOT NULL UNIQUE CHECK(reference LIKE 'emorva-direct-intro-%'),
 amount_minor INTEGER NOT NULL CHECK(typeof(amount_minor)='integer' AND amount_minor>0),
 merchant TEXT NOT NULL CHECK(merchant='2159180'),
 requester_agent TEXT NOT NULL REFERENCES referral_credit_agents(agent_id),
 recipient_agent TEXT NOT NULL REFERENCES referral_credit_agents(agent_id),
 pricing_version TEXT NOT NULL REFERENCES staged_intro_cash_pricing_versions(id) ON DELETE RESTRICT,
 split_kind TEXT NOT NULL CHECK(split_kind IN ('same_agent','cross_agent')),
 requester_agent_amount_minor INTEGER NOT NULL CHECK(requester_agent_amount_minor>0),
 recipient_agent_amount_minor INTEGER NOT NULL CHECK(recipient_agent_amount_minor>=0),
 platform_amount_minor INTEGER NOT NULL CHECK(platform_amount_minor>0),
 requester_subaccount TEXT CHECK(requester_subaccount IS NULL),
 recipient_subaccount TEXT CHECK(recipient_subaccount IS NULL),
 email_hash TEXT NOT NULL,
 created_ms INTEGER NOT NULL,
 expires_ms INTEGER NOT NULL CHECK(expires_ms>created_ms),
 checkout_url TEXT,
 state TEXT NOT NULL DEFAULT 'created' CHECK(state IN ('created','initializing','pending','success','review','refunded')),
 processor_claim TEXT,
 provider_transaction_id TEXT UNIQUE,
 paid_ms INTEGER,
 verified_ms INTEGER,
 fees_minor INTEGER,
 invalidated INTEGER NOT NULL DEFAULT 0 CHECK(invalidated IN (0,1)),
 released_at TEXT,
 review_reason TEXT,
 CHECK(amount_minor=requester_agent_amount_minor+recipient_agent_amount_minor+platform_amount_minor),
 CHECK((split_kind='same_agent' AND requester_agent=recipient_agent AND recipient_agent_amount_minor=0 AND recipient_subaccount IS NULL) OR
 (split_kind='cross_agent' AND requester_agent<>recipient_agent AND recipient_agent_amount_minor>0)),
 CHECK(state<>'success' OR (provider_transaction_id IS NOT NULL AND paid_ms IS NOT NULL AND verified_ms IS NOT NULL)),
 CHECK(released_at IS NULL OR provider_transaction_id IS NOT NULL)
);
CREATE TRIGGER IF NOT EXISTS staged_intro_manual_immutable
BEFORE UPDATE ON staged_intro_manual_orders
WHEN NEW.connection_id<>OLD.connection_id OR NEW.payer_id<>OLD.payer_id OR NEW.reference<>OLD.reference OR NEW.amount_minor<>OLD.amount_minor OR NEW.merchant<>OLD.merchant
 OR NEW.requester_agent<>OLD.requester_agent OR NEW.recipient_agent<>OLD.recipient_agent OR NEW.pricing_version<>OLD.pricing_version
 OR NEW.split_kind<>OLD.split_kind OR NEW.requester_agent_amount_minor<>OLD.requester_agent_amount_minor
 OR NEW.recipient_agent_amount_minor<>OLD.recipient_agent_amount_minor OR NEW.platform_amount_minor<>OLD.platform_amount_minor
 OR NEW.requester_subaccount IS NOT OLD.requester_subaccount OR NEW.recipient_subaccount IS NOT OLD.recipient_subaccount
 OR NEW.email_hash<>OLD.email_hash OR NEW.created_ms<>OLD.created_ms OR NEW.expires_ms<>OLD.expires_ms
 OR (OLD.provider_transaction_id IS NOT NULL AND NEW.provider_transaction_id IS NOT OLD.provider_transaction_id)
 OR (OLD.paid_ms IS NOT NULL AND NEW.paid_ms IS NOT OLD.paid_ms)
 OR (OLD.checkout_url IS NOT NULL AND NEW.checkout_url IS NOT OLD.checkout_url)
 OR (OLD.released_at IS NOT NULL AND NEW.released_at IS NOT OLD.released_at)
 OR (OLD.invalidated=1 AND NEW.invalidated<>1)
 OR (OLD.state IN ('review','refunded') AND NEW.state NOT IN ('review','refunded'))
 OR (OLD.state='success' AND NEW.state NOT IN ('success','review','refunded'))
BEGIN SELECT RAISE(ABORT,'Paystack order identity is immutable'); END;

CREATE TRIGGER IF NOT EXISTS staged_intro_manual_reservation_guard
BEFORE INSERT ON staged_intro_manual_orders
WHEN EXISTS(SELECT 1 FROM staged_intro_build_wave_orders WHERE connection_id=NEW.connection_id)
 OR EXISTS(SELECT 1 FROM staged_intro_paystack_orders WHERE connection_id=NEW.connection_id)
 OR EXISTS(SELECT 1 FROM staged_intro_direct_founder_releases WHERE connection_id=NEW.connection_id)
 OR EXISTS(SELECT 1 FROM staged_intro_direct_founder_entitlements WHERE member_id=NEW.payer_id AND revoked_at IS NULL)
 OR EXISTS(SELECT 1 FROM staged_intro_paystack_split_eligible WHERE id=NEW.connection_id)
 OR NOT ((NEW.split_kind='same_agent' AND NEW.amount_minor=500000 AND NEW.requester_agent_amount_minor=450000 AND NEW.recipient_agent_amount_minor=0 AND NEW.platform_amount_minor=50000) OR (NEW.split_kind='cross_agent' AND NEW.amount_minor=700000 AND NEW.requester_agent_amount_minor=315000 AND NEW.recipient_agent_amount_minor=315000 AND NEW.platform_amount_minor=70000))
 OR (EXISTS(SELECT 1 FROM staged_agent_network_scopes WHERE connection_id=NEW.connection_id) AND NOT EXISTS(SELECT 1 FROM staged_agent_network_scope_valid WHERE connection_id=NEW.connection_id AND requester_id=NEW.payer_id AND requester_agent=NEW.requester_agent AND recipient_agent=NEW.recipient_agent))
 OR NOT EXISTS(SELECT 1 FROM staged_intro_manual_eligible q JOIN staged_intro_cash_pricing_versions v ON v.id=NEW.pricing_version
 WHERE q.id=NEW.connection_id AND q.requester_id=NEW.payer_id AND q.requester_agent=NEW.requester_agent AND q.recipient_agent=NEW.recipient_agent
 AND EXISTS(SELECT 1 FROM json_each(v.intents_json) WHERE value=q.intent_id)
 AND ((NEW.split_kind='same_agent' AND NEW.amount_minor=v.same_total_minor AND NEW.requester_agent_amount_minor=v.same_agent_minor AND NEW.recipient_agent_amount_minor=0)
 OR (NEW.split_kind='cross_agent' AND NEW.amount_minor=v.cross_total_minor AND NEW.requester_agent_amount_minor=v.cross_requester_minor AND NEW.recipient_agent_amount_minor=v.cross_recipient_minor)))
BEGIN SELECT RAISE(ABORT,'Introduction payment unavailable'); END;
CREATE TRIGGER IF NOT EXISTS staged_intro_manual_no_parallel_credit
BEFORE INSERT ON staged_web_connection_spends WHEN EXISTS(SELECT 1 FROM staged_intro_manual_orders WHERE connection_id=NEW.connection_id)
BEGIN SELECT RAISE(ABORT,'Paystack order already reserved'); END;
CREATE TRIGGER IF NOT EXISTS staged_intro_manual_no_parallel_bw
BEFORE INSERT ON staged_intro_build_wave_orders WHEN EXISTS(SELECT 1 FROM staged_intro_manual_orders WHERE connection_id=NEW.connection_id)
BEGIN SELECT RAISE(ABORT,'Paystack order already reserved'); END;

CREATE TRIGGER IF NOT EXISTS staged_intro_manual_invalidate_on_contact_removal
AFTER DELETE ON staged_intro_contact_bundles
BEGIN UPDATE staged_intro_manual_orders SET invalidated=1 WHERE connection_id=OLD.connection_id AND released_at IS NULL; END;
CREATE TRIGGER IF NOT EXISTS staged_intro_manual_invalidate_on_contact_change
AFTER UPDATE ON staged_intro_contact_bundles
WHEN NEW.value_encrypted<>OLD.value_encrypted OR NEW.value_iv<>OLD.value_iv
BEGIN UPDATE staged_intro_manual_orders SET invalidated=1 WHERE connection_id=OLD.connection_id AND released_at IS NULL; END;
CREATE TRIGGER IF NOT EXISTS staged_intro_manual_invalidate_on_agreement_removal
AFTER DELETE ON staged_intro_final_consents
BEGIN UPDATE staged_intro_manual_orders SET invalidated=1 WHERE connection_id=OLD.connection_id AND released_at IS NULL; END;

CREATE TRIGGER IF NOT EXISTS staged_intro_manual_release_gate
BEFORE UPDATE OF released_at ON staged_intro_manual_orders
WHEN NEW.released_at IS NOT NULL AND OLD.released_at IS NULL AND
 (NEW.state<>'success' OR NEW.invalidated<>0 OR NEW.provider_transaction_id IS NULL OR
 NEW.paid_ms<NEW.created_ms OR NEW.paid_ms>=NEW.expires_ms OR NEW.verified_ms<NEW.paid_ms OR
 NOT EXISTS(SELECT 1 FROM staged_intro_manual_eligible q WHERE q.id=NEW.connection_id
 AND q.requester_id=NEW.payer_id AND q.requester_agent=NEW.requester_agent AND q.recipient_agent=NEW.recipient_agent))
BEGIN SELECT RAISE(ABORT,'Introduction no longer eligible'); END;
CREATE TRIGGER IF NOT EXISTS staged_intro_manual_release
AFTER UPDATE OF released_at ON staged_intro_manual_orders
WHEN OLD.released_at IS NULL AND NEW.released_at IS NOT NULL
BEGIN
 UPDATE introduction_requests SET state='completed',completed_at=datetime('now')
 WHERE id=NEW.connection_id AND state='pending_payment';
END;
-- Any signed refund/dispute notice suspends future disclosures; previously
-- delivered contact details cannot be recalled.
CREATE TRIGGER IF NOT EXISTS staged_intro_manual_purge_on_hold
AFTER UPDATE OF state ON staged_intro_manual_orders
WHEN NEW.state IN ('review','refunded') AND OLD.state<>NEW.state
BEGIN DELETE FROM staged_intro_contact_bundles WHERE connection_id=NEW.connection_id; END;

-- Never allow another route to reserve the same connection after manual reservation.
CREATE TRIGGER IF NOT EXISTS staged_intro_manual_no_parallel_split BEFORE INSERT ON staged_intro_paystack_orders
WHEN EXISTS(SELECT 1 FROM staged_intro_manual_orders WHERE connection_id=NEW.connection_id)
BEGIN SELECT RAISE(ABORT,'Manual order already reserved'); END;
CREATE TRIGGER IF NOT EXISTS staged_intro_manual_no_parallel_founder BEFORE INSERT ON staged_intro_direct_founder_releases
WHEN EXISTS(SELECT 1 FROM staged_intro_manual_orders WHERE connection_id=NEW.connection_id)
BEGIN SELECT RAISE(ABORT,'Manual order already reserved'); END;
CREATE TRIGGER IF NOT EXISTS staged_intro_manual_no_delete BEFORE DELETE ON staged_intro_manual_orders
BEGIN SELECT RAISE(ABORT,'Manual order audit immutable'); END;
CREATE TRIGGER IF NOT EXISTS staged_intro_manual_transaction_isolation BEFORE UPDATE OF provider_transaction_id ON staged_intro_manual_orders
WHEN NEW.provider_transaction_id IS NOT NULL AND EXISTS(SELECT 1 FROM staged_intro_paystack_orders WHERE provider_transaction_id=NEW.provider_transaction_id)
BEGIN SELECT RAISE(ABORT,'Transaction already reserved'); END;
CREATE TRIGGER IF NOT EXISTS staged_intro_split_transaction_isolation BEFORE UPDATE OF provider_transaction_id ON staged_intro_paystack_orders
WHEN NEW.provider_transaction_id IS NOT NULL AND EXISTS(SELECT 1 FROM staged_intro_manual_orders WHERE provider_transaction_id=NEW.provider_transaction_id)
BEGIN SELECT RAISE(ABORT,'Transaction already reserved'); END;

CREATE TABLE IF NOT EXISTS staged_intro_manual_payables (
 reference TEXT NOT NULL REFERENCES staged_intro_manual_orders(reference),
 agent_id TEXT NOT NULL REFERENCES referral_credit_agents(agent_id),
 amount_minor INTEGER NOT NULL CHECK(amount_minor IN (450000,315000)),
 PRIMARY KEY(reference,agent_id)
);
CREATE TRIGGER IF NOT EXISTS staged_intro_manual_payables_create AFTER UPDATE OF released_at ON staged_intro_manual_orders
WHEN OLD.released_at IS NULL AND NEW.released_at IS NOT NULL
BEGIN
 INSERT INTO staged_intro_manual_payables VALUES(NEW.reference,NEW.requester_agent,NEW.requester_agent_amount_minor);
 INSERT INTO staged_intro_manual_payables SELECT NEW.reference,NEW.recipient_agent,NEW.recipient_agent_amount_minor WHERE NEW.recipient_agent_amount_minor>0;
END;
CREATE TRIGGER IF NOT EXISTS staged_intro_manual_payables_insert_guard BEFORE INSERT ON staged_intro_manual_payables
WHEN NOT EXISTS(SELECT 1 FROM staged_intro_manual_orders o WHERE o.reference=NEW.reference AND o.state='success' AND o.released_at IS NOT NULL
 AND ((o.requester_agent=NEW.agent_id AND o.requester_agent_amount_minor=NEW.amount_minor)
 OR (o.recipient_agent=NEW.agent_id AND o.recipient_agent_amount_minor=NEW.amount_minor)))
BEGIN SELECT RAISE(ABORT,'Payable requires verified release'); END;
CREATE TRIGGER IF NOT EXISTS staged_intro_manual_payables_immutable BEFORE UPDATE ON staged_intro_manual_payables BEGIN SELECT RAISE(ABORT,'Payable immutable'); END;
CREATE TRIGGER IF NOT EXISTS staged_intro_manual_payables_no_delete BEFORE DELETE ON staged_intro_manual_payables BEGIN SELECT RAISE(ABORT,'Payable immutable'); END;

-- This records an already completed external bank settlement, never initiates one.
CREATE TABLE IF NOT EXISTS staged_intro_manual_settlements (
 reference TEXT NOT NULL,
 agent_id TEXT NOT NULL,
 amount_minor INTEGER NOT NULL,
 transfer_reference TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK(length(transfer_reference) BETWEEN 6 AND 120),
 recorded_by TEXT NOT NULL REFERENCES staged_founder_roles(member_id),
 recorded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(reference,agent_id),
 FOREIGN KEY(reference,agent_id) REFERENCES staged_intro_manual_payables(reference,agent_id)
);
CREATE TRIGGER IF NOT EXISTS staged_intro_manual_settlement_guard BEFORE INSERT ON staged_intro_manual_settlements
WHEN NOT EXISTS(SELECT 1 FROM staged_intro_manual_payables p JOIN staged_intro_manual_orders o ON o.reference=p.reference WHERE p.reference=NEW.reference AND p.agent_id=NEW.agent_id AND p.amount_minor=NEW.amount_minor
 AND o.state='success' AND o.released_at IS NOT NULL AND o.provider_transaction_id IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'Settlement requires verified payable'); END;
CREATE TRIGGER IF NOT EXISTS staged_intro_manual_settlement_immutable BEFORE UPDATE ON staged_intro_manual_settlements BEGIN SELECT RAISE(ABORT,'Settlement audit immutable'); END;
CREATE TRIGGER IF NOT EXISTS staged_intro_manual_settlement_no_delete BEFORE DELETE ON staged_intro_manual_settlements BEGIN SELECT RAISE(ABORT,'Settlement audit immutable'); END;
