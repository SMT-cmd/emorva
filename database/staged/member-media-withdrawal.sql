-- Members can withdraw their own website media immediately without erasing
-- immutable review evidence or making an unapproved deletion decision.
ALTER TABLE profile_media ADD COLUMN withdrawn_at TEXT;
