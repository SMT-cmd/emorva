CREATE TABLE IF NOT EXISTS emorva_whatsapp_group (
 id INTEGER PRIMARY KEY CHECK(id=1),
 invite TEXT,
 revision INTEGER NOT NULL DEFAULT 0,
 updated_at INTEGER
);
INSERT OR IGNORE INTO emorva_whatsapp_group(id) VALUES(1);
