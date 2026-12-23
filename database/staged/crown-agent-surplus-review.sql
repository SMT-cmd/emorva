-- Additive, dedicated Crown D1 only. No rewards, payouts or campaign seeded.
CREATE TABLE IF NOT EXISTS crown_agent_surplus_reviews (
 id TEXT PRIMARY KEY,
 round_id TEXT NOT NULL REFERENCES crown_rounds(id),
 founder_id TEXT NOT NULL,
 created_ms INTEGER NOT NULL CHECK(created_ms>0),
 rules_digest TEXT NOT NULL CHECK(length(rules_digest)=64),
 source_digest TEXT NOT NULL CHECK(length(source_digest)=64),
 input_digest TEXT NOT NULL CHECK(length(input_digest)=64),
 result TEXT NOT NULL CHECK(result IN ('review','provisional','no_surplus','no_eligible')),
 inputs_json TEXT NOT NULL CHECK(json_valid(inputs_json)),
 result_json TEXT NOT NULL CHECK(json_valid(result_json)),
 UNIQUE(round_id,source_digest,input_digest)
);
CREATE INDEX IF NOT EXISTS crown_agent_surplus_round ON crown_agent_surplus_reviews(round_id,created_ms);
CREATE TRIGGER IF NOT EXISTS crown_agent_surplus_review_immutable BEFORE UPDATE ON crown_agent_surplus_reviews
BEGIN SELECT RAISE(ABORT,'Surplus review snapshot is immutable'); END;

-- A new, separate purpose consent. The earlier measurement opt-in is not a
-- consent to include an entrant in a provisional monetary reward calculation.
CREATE TABLE IF NOT EXISTS crown_agent_reward_consents (
 round_id TEXT NOT NULL, slug TEXT NOT NULL, rules_digest TEXT NOT NULL CHECK(length(rules_digest)=64),
 agreed_ms INTEGER NOT NULL CHECK(agreed_ms>0),
 PRIMARY KEY(round_id,slug),
 FOREIGN KEY(round_id,slug) REFERENCES crown_entries(round_id,slug) ON DELETE CASCADE
);
