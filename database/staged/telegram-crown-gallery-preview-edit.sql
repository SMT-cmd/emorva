-- Single edit of the separately confirmed generic replacement post.
-- Existing send receipts remain read-only, and ambiguous edits never replay.
CREATE TABLE IF NOT EXISTS staged_telegram_crown_gallery_preview_edit (
 key TEXT PRIMARY KEY CHECK(key='edit-crown-first-gallery-preview-v2-emorva-crown-jan7-2027'),
 attempted_ms INTEGER NOT NULL,
 confirmed_ms INTEGER,
 message_id INTEGER NOT NULL CHECK(message_id>0)
);
