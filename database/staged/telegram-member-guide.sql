-- Additive optional private bot guide. Presence enables guide choice, not
-- automatic contact. A private sender explicitly chooses a reminder each time.
CREATE TABLE IF NOT EXISTS staged_telegram_member_guides(
 chat_id TEXT PRIMARY KEY CHECK(length(chat_id) BETWEEN 1 AND 16 AND chat_id NOT GLOB '*[^0-9]*'),
 member_id TEXT REFERENCES members(id) ON DELETE CASCADE,
 goal TEXT NOT NULL CHECK(goal IN ('match','crown','vote')),
 due_ms INTEGER, opted_ms INTEGER, claimed_ms INTEGER, delivered_ms INTEGER,
 updated_ms INTEGER NOT NULL CHECK(updated_ms>0),
 CHECK((due_ms IS NULL AND opted_ms IS NULL) OR (due_ms=opted_ms+86400000 AND opted_ms>0)),
 CHECK(claimed_ms IS NULL OR claimed_ms>=due_ms),
 CHECK(delivered_ms IS NULL OR delivered_ms>=claimed_ms)
);
CREATE INDEX IF NOT EXISTS staged_telegram_member_guide_due ON staged_telegram_member_guides(due_ms) WHERE claimed_ms IS NULL;
CREATE INDEX IF NOT EXISTS staged_telegram_member_guides_linked ON staged_telegram_member_guides(member_id,claimed_ms) WHERE member_id IS NOT NULL;
-- Telegram may redeliver the same callback/message after a user stops. Keep
-- opaque transport IDs (no message text) for the bounded replay window.
CREATE TABLE IF NOT EXISTS staged_telegram_member_guide_actions(
 chat_id TEXT NOT NULL, action_id TEXT NOT NULL CHECK(length(action_id) BETWEEN 3 AND 132), observed_ms INTEGER NOT NULL,
 PRIMARY KEY(chat_id,action_id)
);
CREATE INDEX IF NOT EXISTS staged_telegram_member_guide_actions_age ON staged_telegram_member_guide_actions(observed_ms);
