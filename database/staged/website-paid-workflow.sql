-- Integration branch only. Apply after all staged prerequisites documented in docs/PAID_FLOW_TEST.md.
CREATE TABLE IF NOT EXISTS staged_website_connections(
 id TEXT PRIMARY KEY REFERENCES introduction_requests(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS staged_website_preview_choice(
 member_id TEXT PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE,
 media_id TEXT NOT NULL UNIQUE REFERENCES profile_media(id) ON DELETE CASCADE,
 opted_in_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS staged_website_notification_optins(
 member_id TEXT PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS staged_website_outbox(
 connection_id TEXT NOT NULL REFERENCES introduction_requests(id),
 member_id TEXT NOT NULL REFERENCES members(id),
 kind TEXT NOT NULL CHECK(kind IN ('request','reply','settled')),
 PRIMARY KEY(connection_id,member_id,kind)
);
-- A receipt and the paid state are committed in the same SQLite statement.
CREATE TRIGGER IF NOT EXISTS staged_website_complete_after_spend AFTER INSERT ON staged_web_connection_spends
WHEN EXISTS (SELECT 1 FROM staged_website_connections WHERE id=NEW.connection_id)
BEGIN
 UPDATE introduction_requests SET state='completed',completed_at=datetime('now') WHERE id=NEW.connection_id AND state='pending_payment';
END;
