-- Member D1: exact source event and partner receipt association. No personal data or media copied.
CREATE TABLE IF NOT EXISTS community_crown_slots (
 slot TEXT PRIMARY KEY, round TEXT NOT NULL, slug TEXT NOT NULL, UNIQUE(round,slug)
);
CREATE TABLE IF NOT EXISTS community_partner_crown_posts (
 agent_id TEXT NOT NULL, slot TEXT NOT NULL, round TEXT NOT NULL, slug TEXT NOT NULL,
 display_state TEXT NOT NULL CHECK(display_state IN ('generic','identified','unknown')),
 edit_version INTEGER NOT NULL DEFAULT 0, edit_claim INTEGER NOT NULL DEFAULT 0,
 edit_status TEXT, PRIMARY KEY(agent_id,slot), UNIQUE(agent_id,round,slug),
 FOREIGN KEY(agent_id,slot) REFERENCES community_partner_log(agent_id,slot)
);
