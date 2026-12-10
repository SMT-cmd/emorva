CREATE TABLE IF NOT EXISTS staged_operations_roles(
 member_id TEXT NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
 role TEXT NOT NULL CHECK(role IN ('trust_safety','finance')),
 granted_by TEXT NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
 granted_at INTEGER NOT NULL DEFAULT (unixepoch()),
 revoked_at INTEGER,
 revoked_by TEXT REFERENCES members(id) ON DELETE RESTRICT,
 PRIMARY KEY(member_id,role),
 CHECK(member_id<>granted_by),
 CHECK((revoked_at IS NULL AND revoked_by IS NULL) OR (revoked_at IS NOT NULL AND revoked_by IS NOT NULL))
);
CREATE TABLE IF NOT EXISTS staged_operations_audit(
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 member_id TEXT NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
 role TEXT NOT NULL,
 actor TEXT NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
 action TEXT NOT NULL CHECK(action IN ('grant','revoke')),
 occurred_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE TRIGGER IF NOT EXISTS operations_role_insert_audit AFTER INSERT ON staged_operations_roles
BEGIN
 INSERT INTO staged_operations_audit(member_id,role,actor,action) VALUES(NEW.member_id,NEW.role,NEW.granted_by,'grant');
END;
CREATE TRIGGER IF NOT EXISTS operations_role_regrant_audit AFTER UPDATE OF revoked_at ON staged_operations_roles
WHEN OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS NULL
BEGIN
 INSERT INTO staged_operations_audit(member_id,role,actor,action) VALUES(NEW.member_id,NEW.role,NEW.granted_by,'grant');
END;
CREATE TRIGGER IF NOT EXISTS operations_role_revoke_audit AFTER UPDATE OF revoked_at ON staged_operations_roles
WHEN OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL
BEGIN
 INSERT INTO staged_operations_audit(member_id,role,actor,action) VALUES(NEW.member_id,NEW.role,NEW.revoked_by,'revoke');
END;
CREATE TRIGGER IF NOT EXISTS operations_audit_no_update BEFORE UPDATE ON staged_operations_audit
BEGIN SELECT RAISE(ABORT,'immutable role history'); END;
CREATE TRIGGER IF NOT EXISTS operations_audit_no_delete BEFORE DELETE ON staged_operations_audit
BEGIN SELECT RAISE(ABORT,'immutable role history'); END;
