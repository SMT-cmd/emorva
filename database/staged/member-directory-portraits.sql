CREATE TABLE IF NOT EXISTS member_directory_portraits (
 member_id TEXT PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE,
 ref TEXT NOT NULL UNIQUE DEFAULT (lower(hex(randomblob(16)))),
 jpeg BLOB CHECK(jpeg IS NULL OR length(jpeg) BETWEEN 100 AND 196608),
 consent_ms INTEGER
);
INSERT OR IGNORE INTO member_directory_portraits(member_id) SELECT id FROM members WHERE status<>'deleted';
CREATE TRIGGER IF NOT EXISTS directory_portrait_created AFTER INSERT ON members WHEN NEW.status<>'deleted'
BEGIN INSERT OR IGNORE INTO member_directory_portraits(member_id) VALUES(NEW.id); END;
CREATE TRIGGER IF NOT EXISTS directory_portrait_removed AFTER UPDATE OF status ON members WHEN NEW.status='deleted'
BEGIN DELETE FROM member_directory_portraits WHERE member_id=NEW.id; END;