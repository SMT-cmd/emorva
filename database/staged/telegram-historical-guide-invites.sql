-- Fixed one-time neutral assistance offer, no historical backfill or recipients
-- seeded. Receipt identity is internal for deduplication and never reported.
CREATE TABLE IF NOT EXISTS staged_telegram_historical_guide_invites(
 member_id TEXT PRIMARY KEY,
 chat_id TEXT NOT NULL UNIQUE,
 kind TEXT NOT NULL CHECK(kind IN ('agent','member')),
 attempted_ms INTEGER NOT NULL CHECK(attempted_ms>0),
 delivered_ms INTEGER,
 CHECK(delivered_ms IS NULL OR delivered_ms>=attempted_ms)
);
-- Capture explicit new stop requests even when no guide/agent state exists.
CREATE TABLE IF NOT EXISTS staged_telegram_historical_guide_stops(
 chat_id TEXT PRIMARY KEY, stopped_ms INTEGER NOT NULL CHECK(stopped_ms>0)
);
-- Durable cap independent of deletion of a linked member or receipt row.
CREATE TABLE IF NOT EXISTS staged_telegram_historical_invite_budget(
 key TEXT PRIMARY KEY CHECK(key='historical-guide-v1'), claims INTEGER NOT NULL DEFAULT 0 CHECK(claims BETWEEN 0 AND 5)
);
INSERT OR IGNORE INTO staged_telegram_historical_invite_budget(key) VALUES('historical-guide-v1');
CREATE TRIGGER IF NOT EXISTS staged_telegram_historical_invite_cap BEFORE INSERT ON staged_telegram_historical_guide_invites
 WHEN NOT EXISTS(SELECT 1 FROM staged_telegram_historical_invite_budget WHERE key='historical-guide-v1' AND claims<5)
 BEGIN SELECT RAISE(ABORT,'Historical guide invitation cap reached'); END;
CREATE TRIGGER IF NOT EXISTS staged_telegram_historical_invite_claim AFTER INSERT ON staged_telegram_historical_guide_invites
 BEGIN UPDATE staged_telegram_historical_invite_budget SET claims=claims+1 WHERE key='historical-guide-v1'; END;
CREATE TRIGGER IF NOT EXISTS staged_telegram_historical_invite_immutable BEFORE UPDATE ON staged_telegram_historical_guide_invites
 WHEN NEW.member_id<>OLD.member_id OR NEW.chat_id<>OLD.chat_id OR NEW.kind<>OLD.kind OR NEW.attempted_ms<>OLD.attempted_ms OR OLD.delivered_ms IS NOT NULL OR NEW.delivered_ms IS NULL
 BEGIN SELECT RAISE(ABORT,'Historical guide receipt is immutable'); END;
CREATE TRIGGER IF NOT EXISTS staged_telegram_historical_invite_no_delete BEFORE DELETE ON staged_telegram_historical_guide_invites
 BEGIN SELECT RAISE(ABORT,'Historical guide receipt is immutable'); END;
CREATE TRIGGER IF NOT EXISTS staged_telegram_historical_budget_no_delete BEFORE DELETE ON staged_telegram_historical_invite_budget
 BEGIN SELECT RAISE(ABORT,'Historical guide budget is immutable'); END;
CREATE TRIGGER IF NOT EXISTS staged_telegram_historical_budget_monotonic BEFORE UPDATE ON staged_telegram_historical_invite_budget
 WHEN NEW.key<>OLD.key OR NEW.claims<>OLD.claims+1
 BEGIN SELECT RAISE(ABORT,'Historical guide budget is monotonic'); END;
