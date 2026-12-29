-- One immutable receipt for the concise edit of the confirmed onboarding announcement.
CREATE TABLE IF NOT EXISTS staged_telegram_onboarding_concise_edit (
 key TEXT PRIMARY KEY CHECK(key='edit-onboarding-concise-v1'),
 attempted_ms INTEGER NOT NULL,
 confirmed_ms INTEGER,
 message_id INTEGER NOT NULL CHECK(message_id=16)
);
