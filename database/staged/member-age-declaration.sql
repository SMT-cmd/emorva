-- A self-declaration is not an age-assurance decision.
-- Store only the account reference, confirmation bit and timestamp; not the age.
CREATE TABLE IF NOT EXISTS member_age_declarations (
 member_id TEXT PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE,
 declared_18_or_older INTEGER NOT NULL DEFAULT 1 CHECK(declared_18_or_older=1),
 declared_at TEXT NOT NULL DEFAULT (datetime('now'))
);
