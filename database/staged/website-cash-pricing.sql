-- Founder-only proposed NGN cash pricing. No activation state or payment mutation.
CREATE TABLE IF NOT EXISTS staged_intro_cash_pricing_versions (
 id TEXT PRIMARY KEY CHECK(length(id)=36),
 created_by TEXT NOT NULL REFERENCES members(id),
 created_at TEXT NOT NULL DEFAULT(datetime('now')),
 intents_json TEXT NOT NULL CHECK(json_valid(intents_json) AND json_type(intents_json)='array' AND json_array_length(intents_json) BETWEEN 1 AND 13),
 same_total_minor INTEGER NOT NULL CHECK(typeof(same_total_minor)='integer' AND same_total_minor BETWEEN 2 AND 1000000000),
 same_agent_minor INTEGER NOT NULL CHECK(typeof(same_agent_minor)='integer' AND same_agent_minor>0 AND same_agent_minor<same_total_minor),
 cross_total_minor INTEGER NOT NULL CHECK(typeof(cross_total_minor)='integer' AND cross_total_minor BETWEEN same_total_minor AND 1000000000),
 cross_requester_minor INTEGER NOT NULL CHECK(typeof(cross_requester_minor)='integer' AND cross_requester_minor>0),
 cross_recipient_minor INTEGER NOT NULL CHECK(typeof(cross_recipient_minor)='integer' AND cross_recipient_minor>0),
 CHECK(cross_requester_minor+cross_recipient_minor<cross_total_minor)
);
CREATE TRIGGER IF NOT EXISTS staged_intro_cash_pricing_owner BEFORE INSERT ON staged_intro_cash_pricing_versions
WHEN NOT EXISTS(SELECT 1 FROM staged_founder_roles f WHERE f.member_id=NEW.created_by)
 OR EXISTS(SELECT 1 FROM json_each(NEW.intents_json) WHERE type<>'text' OR value NOT IN ('friends','activity','jog','gym','study','gaming','casual','serious','private','marriage','travel','event','creator'))
 OR (SELECT count(DISTINCT value) FROM json_each(NEW.intents_json))<>json_array_length(NEW.intents_json)
BEGIN SELECT RAISE(ABORT,'Invalid founder pricing version'); END;
CREATE TRIGGER IF NOT EXISTS staged_intro_cash_pricing_no_update BEFORE UPDATE ON staged_intro_cash_pricing_versions
BEGIN SELECT RAISE(ABORT,'Cash pricing versions are immutable'); END;
CREATE TRIGGER IF NOT EXISTS staged_intro_cash_pricing_no_delete BEFORE DELETE ON staged_intro_cash_pricing_versions
BEGIN SELECT RAISE(ABORT,'Cash pricing versions are immutable'); END;
