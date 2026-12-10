-- Apply after agent applications, the canonical website ledger, and member safety migrations.
CREATE VIEW IF NOT EXISTS website_verified_credit_agents AS
 SELECT a.agent_id, a.referral_code, p.display_name
 FROM referral_credit_agents a
 JOIN staged_agent_applications p ON p.member_id=a.agent_id AND p.state='approved'
 JOIN members m ON m.id=a.agent_id
 WHERE a.state='active' AND (
  m.status='active' OR (m.status='pending' AND EXISTS (
   SELECT 1 FROM staged_founder_roles f WHERE f.member_id=m.id
  ))
 );

CREATE TABLE IF NOT EXISTS website_topup_requests (
 id TEXT PRIMARY KEY,
 member_id TEXT NOT NULL REFERENCES members(id),
 agent_id TEXT NOT NULL REFERENCES referral_credit_agents(agent_id),
 units INTEGER NOT NULL CHECK(typeof(units)='integer' AND units BETWEEN 1 AND 1000000),
 created_at TEXT NOT NULL DEFAULT (datetime('now')),
 cancelled_at TEXT,
 CHECK(member_id<>agent_id)
);
CREATE INDEX IF NOT EXISTS website_topup_requests_member
 ON website_topup_requests(member_id,created_at);
CREATE INDEX IF NOT EXISTS website_topup_requests_agent
 ON website_topup_requests(agent_id,created_at);

CREATE TABLE IF NOT EXISTS website_topup_fulfilments (
 request_id TEXT PRIMARY KEY REFERENCES website_topup_requests(id),
 receipt_id TEXT NOT NULL UNIQUE,
 agent_id TEXT NOT NULL REFERENCES referral_credit_agents(agent_id),
 attestation_ref TEXT NOT NULL COLLATE NOCASE CHECK(length(attestation_ref) BETWEEN 3 AND 65),
 created_at TEXT NOT NULL DEFAULT (datetime('now')),
 UNIQUE(agent_id,attestation_ref)
);

CREATE TRIGGER IF NOT EXISTS website_topup_request_guard BEFORE INSERT ON website_topup_requests
BEGIN
 SELECT CASE WHEN NOT EXISTS (
  SELECT 1 FROM referral_credit_members l
  JOIN website_verified_credit_agents a ON a.agent_id=l.agent_id
  JOIN members m ON m.id=l.member_id AND m.status='active'
  WHERE l.member_id=NEW.member_id AND l.agent_id=NEW.agent_id
 ) THEN RAISE(ABORT,'top-up requires a verified assigned agent') END;
 SELECT CASE WHEN EXISTS (
  SELECT 1 FROM website_topup_requests r
  WHERE r.member_id=NEW.member_id AND r.cancelled_at IS NULL
  AND NOT EXISTS (SELECT 1 FROM website_topup_fulfilments f WHERE f.request_id=r.id)
 ) THEN RAISE(ABORT,'open top-up already exists') END;
END;

CREATE TRIGGER IF NOT EXISTS website_topup_request_only_cancel BEFORE UPDATE ON website_topup_requests
WHEN NEW.id<>OLD.id OR NEW.member_id<>OLD.member_id OR NEW.agent_id<>OLD.agent_id
 OR NEW.units<>OLD.units OR NEW.created_at<>OLD.created_at OR OLD.cancelled_at IS NOT NULL
 OR NEW.cancelled_at IS NULL OR EXISTS (SELECT 1 FROM website_topup_fulfilments f WHERE f.request_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'only an open top-up may be cancelled'); END;

CREATE TRIGGER IF NOT EXISTS website_topup_request_no_delete BEFORE DELETE ON website_topup_requests
BEGIN SELECT RAISE(ABORT,'top-up requests are retained for reconciliation'); END;

CREATE VIEW IF NOT EXISTS website_agent_lot_stock AS
 SELECT l.agent_id,l.id AS lot_id,l.created_at,
  l.issued_units-COALESCE(SUM(s.units),0) AS available
 FROM referral_credit_lots l
 LEFT JOIN referral_credit_allocations s ON s.lot_id=l.id
 GROUP BY l.id;

CREATE TRIGGER IF NOT EXISTS website_topup_fulfilment_guard BEFORE INSERT ON website_topup_fulfilments
BEGIN
 SELECT CASE WHEN NOT EXISTS (
  SELECT 1 FROM website_topup_requests r
  JOIN referral_credit_members l ON l.member_id=r.member_id AND l.agent_id=r.agent_id
  JOIN website_verified_credit_agents a ON a.agent_id=r.agent_id
  JOIN members m ON m.id=r.member_id AND m.status='active'
  WHERE r.id=NEW.request_id AND r.agent_id=NEW.agent_id AND r.cancelled_at IS NULL
 ) THEN RAISE(ABORT,'eligible top-up with assigned agent required') END;
 SELECT CASE WHEN (
  SELECT COALESCE(SUM(available),0) FROM website_agent_lot_stock WHERE agent_id=NEW.agent_id
 )<(SELECT units FROM website_topup_requests WHERE id=NEW.request_id)
 THEN RAISE(ABORT,'insufficient agent stock') END;
END;

CREATE TRIGGER IF NOT EXISTS website_topup_allocate AFTER INSERT ON website_topup_fulfilments
BEGIN
 INSERT INTO referral_credit_allocations(id,lot_id,agent_id,recipient_id,sale_reference,units)
 SELECT NEW.receipt_id||':'||stock.lot_id,stock.lot_id,stock.agent_id,r.member_id,
  'topup:'||r.id||':'||stock.lot_id,MIN(r.units-stock.prior,stock.available)
 FROM (
  SELECT a.lot_id,a.agent_id,a.available,COALESCE(SUM(a.available) OVER (
   ORDER BY a.created_at,a.lot_id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
  ),0) AS prior
  FROM website_agent_lot_stock a WHERE a.agent_id=NEW.agent_id AND a.available>0
 ) AS stock
 JOIN website_topup_requests r ON r.id=NEW.request_id
 WHERE stock.prior<r.units;
END;

CREATE TRIGGER IF NOT EXISTS website_topup_fulfilment_no_update BEFORE UPDATE ON website_topup_fulfilments
BEGIN SELECT RAISE(ABORT,'top-up fulfilments are append-only'); END;

CREATE TRIGGER IF NOT EXISTS website_topup_fulfilment_no_delete BEFORE DELETE ON website_topup_fulfilments
BEGIN SELECT RAISE(ABORT,'top-up fulfilments are append-only'); END;
