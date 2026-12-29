-- One founder-authorized generic gallery replacement, separate from all
-- original Crown announcements and recurring engagement deliveries.
CREATE TABLE IF NOT EXISTS staged_telegram_crown_gallery_replacement (
 key TEXT PRIMARY KEY CHECK(key='crown-first-gallery-replacement-emorva-crown-jan7-2027'),
 attempted_ms INTEGER NOT NULL,
 confirmed_ms INTEGER,
 message_id INTEGER
);
