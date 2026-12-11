CREATE TABLE member_support_requests (
 id TEXT PRIMARY KEY,
 member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 kind TEXT NOT NULL CHECK(kind IN ('account_help','safety_help','privacy_access','privacy_correction','privacy_deletion')),
 state TEXT NOT NULL DEFAULT 'open' CHECK(state IN ('open','closed')),
 created_at TEXT NOT NULL DEFAULT (datetime('now')),
 closed_at TEXT,
 CHECK((state='open' AND closed_at IS NULL) OR (state='closed' AND closed_at IS NOT NULL))
);
CREATE UNIQUE INDEX member_support_open_unique ON member_support_requests(member_id,kind) WHERE state='open';
CREATE INDEX member_support_history ON member_support_requests(member_id,created_at DESC,id);
CREATE INDEX member_support_queue ON member_support_requests(state,created_at,id);
