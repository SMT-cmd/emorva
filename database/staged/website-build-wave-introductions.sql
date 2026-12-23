-- Apply after website introduction contacts, joint checkout and credit migrations.
CREATE TABLE IF NOT EXISTS staged_intro_build_wave_orders (
 connection_id TEXT PRIMARY KEY REFERENCES staged_intro_exchanges(connection_id) ON DELETE RESTRICT,
 payer_id TEXT NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
 reference TEXT NOT NULL UNIQUE,
 sku TEXT NOT NULL,
 amount_minor INTEGER NOT NULL CHECK(typeof(amount_minor)='integer' AND amount_minor>0),
 merchant TEXT NOT NULL,
 provider TEXT NOT NULL CHECK(provider='kora'),
 account TEXT NOT NULL,
 requester_agent TEXT NOT NULL REFERENCES referral_credit_agents(agent_id),
 recipient_agent TEXT NOT NULL REFERENCES referral_credit_agents(agent_id),
 pricing_version TEXT NOT NULL REFERENCES staged_intro_cash_pricing_versions(id) ON DELETE RESTRICT,
 split_kind TEXT NOT NULL CHECK(split_kind IN ('same_agent','cross_agent')),
 requester_agent_amount_minor INTEGER NOT NULL CHECK(typeof(requester_agent_amount_minor)='integer' AND requester_agent_amount_minor>0),
 recipient_agent_amount_minor INTEGER NOT NULL CHECK(typeof(recipient_agent_amount_minor)='integer' AND recipient_agent_amount_minor>=0),
 platform_amount_minor INTEGER NOT NULL CHECK(typeof(platform_amount_minor)='integer' AND platform_amount_minor>0),
 split_route TEXT NOT NULL CHECK(length(split_route) BETWEEN 3 AND 128),
 split_reference TEXT NOT NULL CHECK(length(split_reference) BETWEEN 3 AND 128),
 order_id TEXT UNIQUE,
 state TEXT NOT NULL DEFAULT 'created' CHECK(state IN ('created','pending','failed','cancelled','success','refunded')),
 version INTEGER NOT NULL DEFAULT 0 CHECK(version>=0),
 invalidated INTEGER NOT NULL DEFAULT 0 CHECK(invalidated IN (0,1)),
 released_at TEXT,
 attempt_ref TEXT,
 last_event_at TEXT,
 CHECK((split_kind='same_agent' AND requester_agent=recipient_agent AND recipient_agent_amount_minor=0) OR (split_kind='cross_agent' AND requester_agent<>recipient_agent AND recipient_agent_amount_minor>0)),
 CHECK(amount_minor=requester_agent_amount_minor+recipient_agent_amount_minor+platform_amount_minor)
);
CREATE INDEX IF NOT EXISTS idx_staged_intro_bw_late_review
ON staged_intro_build_wave_orders (last_event_at DESC,reference)
WHERE state='success' AND released_at IS NULL;

-- The exact same eligibility predicate is used for quoting, reserving the
-- route, and atomically marking an externally paid connection complete.
CREATE VIEW IF NOT EXISTS staged_intro_build_wave_eligible AS
 SELECT i.id,i.intent_id,i.requester_id
 FROM introduction_requests i
 JOIN staged_website_connections w ON w.id=i.id
 JOIN staged_intro_exchanges x ON x.connection_id=i.id
 JOIN members a ON a.id=i.requester_id
 JOIN members b ON b.id=i.recipient_id
 JOIN staged_intro_final_consents fa ON fa.connection_id=i.id AND fa.member_id=a.id
 JOIN staged_intro_final_consents fb ON fb.connection_id=i.id AND fb.member_id=b.id
 JOIN staged_intro_contact_bundles ca ON ca.connection_id=i.id AND ca.member_id=a.id
 JOIN staged_intro_contact_bundles cb ON cb.connection_id=i.id AND cb.member_id=b.id
 WHERE i.state='pending_payment' AND julianday(i.expires_at)>julianday('now')
 AND i.requester_approved_at IS NOT NULL AND i.recipient_approved_at IS NOT NULL
 AND a.status='active' AND b.status='active'
 AND a.adult_assurance_status='passed' AND b.adult_assurance_status='passed'
 AND coalesce(a.telegram_user_id,'')<>'' AND coalesce(b.telegram_user_id,'')<>''
 AND NOT EXISTS(SELECT 1 FROM member_block_pairs p WHERE p.member_a=a.id AND p.member_b=b.id)
 AND NOT EXISTS(SELECT 1 FROM member_block_closed_interactions z WHERE z.introduction_id=i.id)
 AND NOT EXISTS(SELECT 1 FROM staged_website_joint_checkout j WHERE j.connection_id=i.id)
 AND NOT EXISTS(SELECT 1 FROM staged_web_connection_spends s WHERE s.connection_id=i.id);

-- Both agents are resolved from canonical member assignment and independently
-- approved applications; no browser-supplied agent or recipient is accepted.
CREATE VIEW IF NOT EXISTS staged_intro_build_wave_split_eligible AS
 SELECT q.*,la.agent_id AS requester_agent,lb.agent_id AS recipient_agent
 FROM staged_intro_build_wave_eligible q
 JOIN introduction_requests i ON i.id=q.id
 JOIN referral_credit_members la ON la.member_id=q.requester_id
 JOIN referral_credit_members lb ON lb.member_id=i.recipient_id
 JOIN referral_credit_agents aa ON aa.agent_id=la.agent_id AND aa.state='active'
 JOIN referral_credit_agents ab ON ab.agent_id=lb.agent_id AND ab.state='active'
 JOIN staged_agent_applications pa ON pa.member_id=aa.agent_id AND pa.state='approved'
 JOIN staged_agent_applications pb ON pb.member_id=ab.agent_id AND pb.state='approved'
 JOIN members ma ON ma.id=aa.agent_id AND ma.status='active'
 JOIN members mb ON mb.id=ab.agent_id AND mb.status='active';

-- No update (including a retry) may rewrite a reserved quote or agent mapping.
CREATE TRIGGER IF NOT EXISTS staged_intro_bw_immutable_split
BEFORE UPDATE ON staged_intro_build_wave_orders
WHEN NEW.connection_id<>OLD.connection_id OR NEW.payer_id<>OLD.payer_id
 OR NEW.reference<>OLD.reference OR NEW.sku<>OLD.sku OR NEW.amount_minor<>OLD.amount_minor
 OR NEW.merchant<>OLD.merchant OR NEW.provider<>OLD.provider OR NEW.account<>OLD.account
 OR NEW.requester_agent<>OLD.requester_agent OR NEW.recipient_agent<>OLD.recipient_agent
 OR NEW.pricing_version<>OLD.pricing_version OR NEW.split_kind<>OLD.split_kind
 OR NEW.platform_amount_minor<>OLD.platform_amount_minor
 OR NEW.requester_agent_amount_minor<>OLD.requester_agent_amount_minor
 OR NEW.recipient_agent_amount_minor<>OLD.recipient_agent_amount_minor
 OR NEW.split_route<>OLD.split_route OR NEW.split_reference<>OLD.split_reference
 OR (OLD.order_id IS NOT NULL AND NEW.order_id IS NOT OLD.order_id)
BEGIN SELECT RAISE(ABORT,'Build Wave split snapshot is immutable'); END;

-- A locally reserved external checkout may already have received payment,
-- even when the remote result is unknown. Do not debit legacy credit in parallel.
CREATE TRIGGER IF NOT EXISTS staged_intro_bw_no_parallel_credit
BEFORE INSERT ON staged_web_connection_spends
WHEN EXISTS(SELECT 1 FROM staged_intro_build_wave_orders o WHERE o.connection_id=NEW.connection_id)
BEGIN SELECT RAISE(ABORT,'Build Wave payment already reserved'); END;

CREATE TRIGGER IF NOT EXISTS staged_intro_bw_no_parallel_credit_order
BEFORE INSERT ON staged_intro_build_wave_orders
WHEN NOT EXISTS(SELECT 1 FROM staged_intro_build_wave_split_eligible q JOIN staged_intro_cash_pricing_versions v ON v.id=NEW.pricing_version
 WHERE q.id=NEW.connection_id AND q.requester_id=NEW.payer_id AND q.requester_agent=NEW.requester_agent AND q.recipient_agent=NEW.recipient_agent
 AND NEW.sku='intro_'||q.intent_id AND EXISTS(SELECT 1 FROM json_each(v.intents_json) WHERE value=q.intent_id)
 AND ((NEW.split_kind='same_agent' AND NEW.amount_minor=v.same_total_minor AND NEW.requester_agent_amount_minor=v.same_agent_minor AND NEW.recipient_agent_amount_minor=0)
 OR (NEW.split_kind='cross_agent' AND NEW.amount_minor=v.cross_total_minor AND NEW.requester_agent_amount_minor=v.cross_requester_minor AND NEW.recipient_agent_amount_minor=v.cross_recipient_minor)))
BEGIN SELECT RAISE(ABORT,'Introduction checkout no longer available'); END;

CREATE TRIGGER IF NOT EXISTS staged_intro_bw_invalidate_on_contact_removal
AFTER DELETE ON staged_intro_contact_bundles
BEGIN UPDATE staged_intro_build_wave_orders SET invalidated=1 WHERE connection_id=OLD.connection_id AND released_at IS NULL; END;
CREATE TRIGGER IF NOT EXISTS staged_intro_bw_invalidate_on_contact_change
AFTER UPDATE ON staged_intro_contact_bundles
WHEN NEW.value_encrypted<>OLD.value_encrypted OR NEW.value_iv<>OLD.value_iv
BEGIN UPDATE staged_intro_build_wave_orders SET invalidated=1 WHERE connection_id=OLD.connection_id AND released_at IS NULL; END;
CREATE TRIGGER IF NOT EXISTS staged_intro_bw_invalidate_on_agreement_removal
AFTER DELETE ON staged_intro_final_consents
BEGIN UPDATE staged_intro_build_wave_orders SET invalidated=1 WHERE connection_id=OLD.connection_id AND released_at IS NULL; END;

CREATE TRIGGER IF NOT EXISTS staged_intro_bw_release_gate
BEFORE UPDATE OF released_at ON staged_intro_build_wave_orders
WHEN NEW.released_at IS NOT NULL AND OLD.released_at IS NULL AND
 (NEW.state<>'success' OR NEW.invalidated<>0 OR NEW.order_id IS NULL OR NEW.version<=0 OR
  NOT EXISTS(SELECT 1 FROM staged_intro_build_wave_eligible q WHERE q.id=NEW.connection_id AND q.requester_id=NEW.payer_id))
BEGIN SELECT RAISE(ABORT,'Introduction no longer eligible'); END;
CREATE TRIGGER IF NOT EXISTS staged_intro_bw_release
AFTER UPDATE OF released_at ON staged_intro_build_wave_orders
WHEN OLD.released_at IS NULL AND NEW.released_at IS NOT NULL
BEGIN
 UPDATE introduction_requests SET state='completed',completed_at=datetime('now')
 WHERE id=NEW.connection_id AND state='pending_payment';
END;
CREATE TRIGGER IF NOT EXISTS staged_intro_bw_purge_on_refund
AFTER UPDATE OF state ON staged_intro_build_wave_orders
WHEN NEW.state='refunded' AND OLD.state<>NEW.state
BEGIN DELETE FROM staged_intro_contact_bundles WHERE connection_id=NEW.connection_id; END;
