-- Emorva connection workflow: private registration, consent, and lifecycle.
-- Apply after schema.sql and 0002_member_features.sql.
-- Additive only; does not activate payments, contact release, or age-assurance bypass.
ALTER TABLE member_profiles ADD COLUMN gender TEXT;
ALTER TABLE member_profiles ADD COLUMN state_region TEXT;
CREATE TABLE IF NOT EXISTS member_private_contacts (
  member_id TEXT PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE,
  email_encrypted TEXT NOT NULL,
  email_iv TEXT NOT NULL,
  phone_encrypted TEXT,
  phone_iv TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
ALTER TABLE profile_media ADD COLUMN storage_key TEXT;
ALTER TABLE profile_media ADD COLUMN mime_type TEXT;
ALTER TABLE profile_media ADD COLUMN size_bytes INTEGER;
CREATE TABLE IF NOT EXISTS introduction_contact_consents (
  introduction_id TEXT NOT NULL REFERENCES introduction_requests(id) ON DELETE CASCADE,
  member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK(channel IN ('phone')),
  encrypted_value TEXT NOT NULL,
  encrypted_iv TEXT NOT NULL,
  approved_at TEXT NOT NULL DEFAULT (datetime('now')),
  withdrawn_at TEXT,
  PRIMARY KEY(introduction_id,member_id)
);
CREATE INDEX IF NOT EXISTS idx_availability_active ON availability_sessions(intent_id,state,expires_at);
CREATE INDEX IF NOT EXISTS idx_intro_participants ON introduction_requests(recipient_id,state,expires_at);
