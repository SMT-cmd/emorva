-- Preview reporting only. These estimates never mint wallet credits or trigger transfers.
CREATE TABLE IF NOT EXISTS member_invite_codes(
 member_id TEXT PRIMARY KEY REFERENCES members(id),
 code TEXT NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS member_invitations(
 invited_id TEXT PRIMARY KEY REFERENCES members(id),
 inviter_id TEXT NOT NULL REFERENCES members(id),
 created_at TEXT NOT NULL DEFAULT (datetime('now')),
 CHECK(invited_id<>inviter_id)
);
CREATE INDEX IF NOT EXISTS member_invitations_by_inviter ON member_invitations(inviter_id);
CREATE VIEW IF NOT EXISTS member_invitation_preview AS
SELECT i.inviter_id,i.invited_id,
 CASE WHEN EXISTS(
   SELECT 1 FROM staged_web_connection_spends s
   JOIN introduction_requests r ON r.id=s.connection_id
   WHERE s.payer_id=i.invited_id AND r.state='completed' AND s.created_at>=i.created_at
   AND NOT EXISTS(SELECT 1 FROM staged_web_credit_reversals v WHERE v.spend_id=s.id)
   AND NOT EXISTS(SELECT 1 FROM referral_credit_members a WHERE a.member_id=i.invited_id)
 ) THEN 500 ELSE 0 END AS estimate_ngn
FROM member_invitations i;
