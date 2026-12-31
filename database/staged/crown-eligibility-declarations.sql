-- Member D1: explicit Crown-only declaration. Does not alter matchmaking demographics.
CREATE TABLE IF NOT EXISTS crown_eligibility_declarations(
 member_id TEXT PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE,
 declared_at INTEGER NOT NULL,
 version TEXT NOT NULL CHECK(version='crown-woman-18-v1')
);
