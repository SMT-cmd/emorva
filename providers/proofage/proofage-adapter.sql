-- Apply only in isolated provider state. No references to member rows, no PII or hosted URLs.
CREATE TABLE IF NOT EXISTS proofage_reservations(
 workspace_id TEXT NOT NULL,
 attempt_id TEXT NOT NULL,
 expires_at INTEGER NOT NULL,
 verification_id TEXT,
 PRIMARY KEY(workspace_id,attempt_id),
 UNIQUE(workspace_id,verification_id)
);
