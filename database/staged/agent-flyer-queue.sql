CREATE TABLE IF NOT EXISTS emorva_agent_flyer_queue (
 id TEXT PRIMARY KEY,agent_id TEXT NOT NULL,chat_id TEXT NOT NULL,revision INTEGER NOT NULL,
 source_id INTEGER NOT NULL,expires_ms INTEGER NOT NULL,status TEXT NOT NULL DEFAULT 'queued',
 attempted_ms INTEGER,message_id INTEGER,match_url TEXT,crown_url TEXT
);