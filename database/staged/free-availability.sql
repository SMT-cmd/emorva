-- Standalone opt-in status, separate from paid boosts and all wallet balances.
CREATE TABLE IF NOT EXISTS member_free_availability(
 member_id TEXT PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE,
 ends_at INTEGER NOT NULL CHECK(typeof(ends_at)='integer' AND ends_at>0)
);
