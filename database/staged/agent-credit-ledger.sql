-- Staging only. No routes, money movement, redemption, or production migration.
-- Values are per lot; promotional units never represent an agent cash balance.
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS staged_founder_roles (
 member_id TEXT PRIMARY KEY REFERENCES members(id),
 created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS referral_credit_agents (
 agent_id TEXT PRIMARY KEY REFERENCES members(id),
 referral_code TEXT NOT NULL UNIQUE CHECK(length(referral_code) BETWEEN 20 AND 64),
 state TEXT NOT NULL DEFAULT 'active' CHECK(state IN ('active','suspended')),
 created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS referral_credit_members (
 member_id TEXT PRIMARY KEY REFERENCES members(id),
 agent_id TEXT NOT NULL REFERENCES referral_credit_agents(agent_id),
 created_at TEXT NOT NULL DEFAULT (datetime('now')),
 CHECK(member_id<>agent_id)
);
CREATE TABLE IF NOT EXISTS referral_credit_lots (
 id TEXT PRIMARY KEY,
 agent_id TEXT NOT NULL REFERENCES referral_credit_agents(agent_id),
 founder_id TEXT NOT NULL REFERENCES members(id),
 receipt_reference TEXT NOT NULL UNIQUE CHECK(length(trim(receipt_reference))>0),
 received_kobo INTEGER NOT NULL CHECK(typeof(received_kobo)='integer' AND received_kobo BETWEEN 0 AND 9007199254740991),
 issued_units INTEGER NOT NULL CHECK(typeof(issued_units)='integer' AND issued_units BETWEEN 1 AND 9007199254740991),
 created_at TEXT NOT NULL DEFAULT (datetime('now')),
 CHECK((founder_id<>agent_id AND received_kobo>0) OR (founder_id=agent_id AND received_kobo=0))
);
CREATE TABLE IF NOT EXISTS referral_credit_allocations (
 id TEXT PRIMARY KEY,
 lot_id TEXT NOT NULL REFERENCES referral_credit_lots(id),
 agent_id TEXT NOT NULL REFERENCES referral_credit_agents(agent_id),
 recipient_id TEXT NOT NULL REFERENCES members(id),
 sale_reference TEXT NOT NULL CHECK(length(trim(sale_reference))>0),
 units INTEGER NOT NULL CHECK(typeof(units)='integer' AND units BETWEEN 1 AND 9007199254740991),
 created_at TEXT NOT NULL DEFAULT (datetime('now')),
 UNIQUE(agent_id,sale_reference),
 CHECK(recipient_id<>agent_id)
);
CREATE TRIGGER IF NOT EXISTS referral_credit_lot_founder_only BEFORE INSERT ON referral_credit_lots
BEGIN
 SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM staged_founder_roles WHERE member_id=NEW.founder_id)
 THEN RAISE(ABORT,'founder approval required') END;
 SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM referral_credit_agents WHERE agent_id=NEW.agent_id AND state='active')
 THEN RAISE(ABORT,'inactive agent') END;
END;
CREATE INDEX IF NOT EXISTS referral_credit_allocations_lot ON referral_credit_allocations(lot_id);
CREATE TRIGGER IF NOT EXISTS referral_credit_member_active BEFORE INSERT ON referral_credit_members
BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM referral_credit_agents WHERE agent_id=NEW.agent_id AND state='active')
 THEN RAISE(ABORT,'inactive agent') END;
END;
CREATE TRIGGER IF NOT EXISTS referral_credit_check_allocation BEFORE INSERT ON referral_credit_allocations
BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM referral_credit_agents WHERE agent_id=NEW.agent_id AND state='active')
 THEN RAISE(ABORT,'inactive agent') END;
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM referral_credit_members WHERE member_id=NEW.recipient_id AND agent_id=NEW.agent_id)
 THEN RAISE(ABORT,'recipient is not linked to agent') END;
 SELECT CASE WHEN NOT EXISTS(
  SELECT 1 FROM referral_credit_lots l WHERE l.id=NEW.lot_id AND l.agent_id=NEW.agent_id
  AND l.issued_units-COALESCE((SELECT SUM(a.units) FROM referral_credit_allocations a WHERE a.lot_id=l.id),0)>=NEW.units
 ) THEN RAISE(ABORT,'insufficient stock or invalid lot') END;
END;
CREATE TRIGGER IF NOT EXISTS referral_credit_no_lot_update BEFORE UPDATE ON referral_credit_lots BEGIN SELECT RAISE(ABORT,'lot records are append-only'); END;
CREATE TRIGGER IF NOT EXISTS referral_credit_no_lot_delete BEFORE DELETE ON referral_credit_lots BEGIN SELECT RAISE(ABORT,'lot records are append-only'); END;
CREATE TRIGGER IF NOT EXISTS referral_credit_no_allocation_update BEFORE UPDATE ON referral_credit_allocations BEGIN SELECT RAISE(ABORT,'allocation records are append-only'); END;
CREATE TRIGGER IF NOT EXISTS referral_credit_no_allocation_delete BEFORE DELETE ON referral_credit_allocations BEGIN SELECT RAISE(ABORT,'allocation records are append-only'); END;
