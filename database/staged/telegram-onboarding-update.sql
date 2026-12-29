-- One scoped update and one edit of the confirmed pinned welcome; no personal data.
CREATE TABLE IF NOT EXISTS staged_telegram_onboarding_update (
 key TEXT PRIMARY KEY CHECK(key IN ('onboarding-update-v1','edit-pinned-welcome-v1')),
 attempted_ms INTEGER NOT NULL,
 confirmed_ms INTEGER,
 message_id INTEGER
);
