-- Optional additive migration for the separate Crown-only D1, never the member or preview D1.
-- Keep the report disabled until this staging and privacy behavior are verified.
CREATE TABLE IF NOT EXISTS crown_agent_measurement_consents (
 round_id TEXT NOT NULL, slug TEXT NOT NULL,
 agreed_ms INTEGER NOT NULL CHECK(typeof(agreed_ms)='integer' AND agreed_ms>0),
 PRIMARY KEY(round_id,slug),
 FOREIGN KEY(round_id,slug) REFERENCES crown_entries(round_id,slug) ON DELETE CASCADE
);
