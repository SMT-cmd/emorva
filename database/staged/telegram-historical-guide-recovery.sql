-- Exact December 29 incident only; no recipient seed or general retry capability.
CREATE TABLE IF NOT EXISTS staged_telegram_historical_guide_recovery_run(
 original_attempt_ms INTEGER PRIMARY KEY CHECK(original_attempt_ms=1798536085012),
 started_ms INTEGER NOT NULL CHECK(started_ms>original_attempt_ms)
);
CREATE TABLE IF NOT EXISTS staged_telegram_historical_guide_recovery(
 original_attempt_ms INTEGER NOT NULL REFERENCES staged_telegram_historical_guide_recovery_run(original_attempt_ms),
 member_id TEXT PRIMARY KEY REFERENCES staged_telegram_historical_guide_invites(member_id),
 chat_id TEXT NOT NULL UNIQUE, kind TEXT NOT NULL CHECK(kind IN ('agent','member')),
 claimed_ms INTEGER NOT NULL CHECK(claimed_ms>original_attempt_ms), delivered_ms INTEGER,
 CHECK(delivered_ms IS NULL OR delivered_ms>=claimed_ms)
);
CREATE TRIGGER IF NOT EXISTS historical_guide_recovery_run_no_update BEFORE UPDATE ON staged_telegram_historical_guide_recovery_run
 BEGIN SELECT RAISE(ABORT,'Recovery run is immutable'); END;
CREATE TRIGGER IF NOT EXISTS historical_guide_recovery_run_no_delete BEFORE DELETE ON staged_telegram_historical_guide_recovery_run
 BEGIN SELECT RAISE(ABORT,'Recovery run is immutable'); END;
CREATE TRIGGER IF NOT EXISTS historical_guide_recovery_match BEFORE INSERT ON staged_telegram_historical_guide_recovery
 WHEN NOT EXISTS(SELECT 1 FROM staged_telegram_historical_guide_invites r WHERE r.member_id=NEW.member_id AND r.chat_id=NEW.chat_id AND r.kind=NEW.kind AND r.attempted_ms=NEW.original_attempt_ms AND r.delivered_ms IS NULL)
 BEGIN SELECT RAISE(ABORT,'Recovery must match exact unconfirmed original claim'); END;
CREATE TRIGGER IF NOT EXISTS historical_guide_recovery_no_update BEFORE UPDATE ON staged_telegram_historical_guide_recovery
 WHEN NEW.member_id<>OLD.member_id OR NEW.chat_id<>OLD.chat_id OR NEW.kind<>OLD.kind OR NEW.original_attempt_ms<>OLD.original_attempt_ms OR NEW.claimed_ms<>OLD.claimed_ms OR OLD.delivered_ms IS NOT NULL OR NEW.delivered_ms IS NULL
 BEGIN SELECT RAISE(ABORT,'Recovery receipt is immutable'); END;
CREATE TRIGGER IF NOT EXISTS historical_guide_recovery_no_delete BEFORE DELETE ON staged_telegram_historical_guide_recovery
 BEGIN SELECT RAISE(ABORT,'Recovery receipt is immutable'); END;
CREATE TRIGGER IF NOT EXISTS historical_guide_recovery_run_exact_evidence BEFORE INSERT ON staged_telegram_historical_guide_recovery_run
 WHEN NOT EXISTS(SELECT 1 FROM staged_telegram_historical_invite_budget WHERE key='historical-guide-v1' AND claims=5)
 OR (SELECT count(*) FROM staged_telegram_historical_guide_invites)<>5
 OR (SELECT count(*) FROM staged_telegram_historical_guide_invites WHERE attempted_ms=NEW.original_attempt_ms AND delivered_ms IS NULL)<>5
 OR (SELECT count(*) FROM staged_telegram_historical_guide_invites WHERE attempted_ms=NEW.original_attempt_ms AND kind='agent')<>2
 OR (SELECT count(*) FROM staged_telegram_historical_guide_invites WHERE attempted_ms=NEW.original_attempt_ms AND kind='member')<>3
 BEGIN SELECT RAISE(ABORT,'Original no-transport incident evidence does not match'); END;
