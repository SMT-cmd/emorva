-- Disposable D1/SQLite fixture only; deliberately outside migration inventory.
CREATE TABLE emorva_direct_test_modes (
 connection_id TEXT PRIMARY KEY REFERENCES introduction_requests(id),
 mode TEXT NOT NULL CHECK(mode='direct_cash_test_v1')
) STRICT;
CREATE TABLE emorva_direct_test_agent_destinations (
 agent_id TEXT PRIMARY KEY REFERENCES referral_credit_agents(agent_id),
 merchant TEXT NOT NULL, subaccount TEXT NOT NULL, revision TEXT NOT NULL,
 reviewed INTEGER NOT NULL CHECK(reviewed IN (0,1)),
 UNIQUE(merchant,subaccount)
) STRICT;
CREATE VIEW emorva_direct_test_context AS
 SELECT i.id,i.requester_id AS payer_id,i.recipient_id AS peer_id,i.expires_at AS expiry, x.mode,
        a.agent_id AS payer_agent,b.agent_id AS peer_agent,a.merchant AS payer_merchant,b.merchant AS peer_merchant,
        a.subaccount AS payer_dest,b.subaccount AS peer_dest,a.revision AS payer_rev,b.revision AS peer_rev
 FROM emorva_direct_test_modes x JOIN introduction_requests i ON i.id=x.connection_id
 JOIN members m ON m.id=i.requester_id JOIN members n ON n.id=i.recipient_id
 JOIN referral_credit_members rm ON rm.member_id=m.id JOIN referral_credit_members rn ON rn.member_id=n.id
 JOIN website_verified_credit_agents g ON g.agent_id=rm.agent_id
 JOIN website_verified_credit_agents h ON h.agent_id=rn.agent_id
 JOIN members ga ON ga.id=g.agent_id AND ga.status='active'
 JOIN members ha ON ha.id=h.agent_id AND ha.status='active'
 JOIN emorva_direct_test_agent_destinations a ON a.agent_id=g.agent_id AND a.reviewed=1
 JOIN emorva_direct_test_agent_destinations b ON b.agent_id=h.agent_id AND b.reviewed=1
 WHERE i.state='pending_payment' AND i.requester_approved_at IS NOT NULL AND i.recipient_approved_at IS NOT NULL
 AND m.status='active' AND m.adult_assurance_status='passed'
 AND n.status='active' AND n.adult_assurance_status='passed'
 AND i.intent_id IN ('friends','activity','casual','serious','marriage')
 AND julianday(i.expires_at)>julianday('now') AND a.merchant=b.merchant
 AND NOT EXISTS(SELECT 1 FROM member_block_pairs p WHERE p.member_a=m.id AND p.member_b=n.id)
 AND NOT EXISTS(SELECT 1 FROM member_block_closed_interactions z WHERE z.introduction_id=i.id)
 AND NOT EXISTS(SELECT 1 FROM staged_website_joint_checkout j WHERE j.connection_id=i.id);
-- Merely viewing a quote is not a payment attempt. The first active rail
-- wins; a possibly in-flight direct charge never silently falls back to credits.
CREATE TABLE emorva_direct_test_locks (
 connection_id TEXT PRIMARY KEY REFERENCES emorva_direct_test_modes(connection_id),
 reference TEXT NOT NULL UNIQUE REFERENCES emorva_direct_test_quotes(reference),
 locked_at INTEGER NOT NULL
) STRICT;
CREATE TRIGGER emorva_direct_test_lock_guard BEFORE INSERT ON emorva_direct_test_locks
WHEN NOT EXISTS(
 SELECT 1 FROM emorva_direct_test_quotes q JOIN emorva_direct_test_context c ON c.id=q.connection_id
 WHERE q.reference=NEW.reference AND q.connection_id=NEW.connection_id
   AND json_extract(q.quote_json,'$.expiresAt')>NEW.locked_at
   AND json_extract(q.quote_json,'$.payerId')=c.payer_id
   AND json_extract(q.quote_json,'$.otherMemberId')=c.peer_id
   AND q.merchant=c.payer_merchant AND q.merchant=c.peer_merchant
   AND c.payer_agent=json_extract(q.quote_json,'$.recipients[0].agentId')
   AND c.payer_dest=json_extract(q.quote_json,'$.recipients[0].subaccount')
   AND c.payer_rev=json_extract(q.quote_json,'$.recipients[0].revision')
   AND (
    (json_array_length(q.quote_json,'$.recipients')=1 AND c.payer_agent=c.peer_agent AND c.payer_dest=c.peer_dest AND c.payer_rev=c.peer_rev)
    OR (json_array_length(q.quote_json,'$.recipients')=2 AND c.peer_agent=json_extract(q.quote_json,'$.recipients[1].agentId')
     AND c.peer_dest=json_extract(q.quote_json,'$.recipients[1].subaccount') AND c.peer_rev=json_extract(q.quote_json,'$.recipients[1].revision'))
   )
   AND NOT EXISTS(SELECT 1 FROM staged_web_connection_quotes cq
      WHERE cq.connection_id=c.id AND julianday(cq.expires_at)>julianday('now'))
   AND NOT EXISTS(SELECT 1 FROM staged_web_connection_spends cs WHERE cs.connection_id=c.id)
   AND NOT EXISTS(SELECT 1 FROM emorva_direct_test_review dr WHERE dr.reference=q.reference)
)
BEGIN SELECT RAISE(ABORT,'another payment rail or review is active'); END;
CREATE TRIGGER emorva_direct_test_frozen_lock BEFORE UPDATE ON emorva_direct_test_locks
BEGIN SELECT RAISE(ABORT,'payment rail is locked'); END;
CREATE TRIGGER emorva_direct_test_preserve_lock BEFORE DELETE ON emorva_direct_test_locks
BEGIN SELECT RAISE(ABORT,'payment rail is locked'); END;
CREATE TRIGGER emorva_direct_guard_legacy_quote BEFORE INSERT ON staged_web_connection_quotes
WHEN EXISTS(SELECT 1 FROM emorva_direct_test_locks d WHERE d.connection_id=NEW.connection_id)
BEGIN SELECT RAISE(ABORT,'introduction uses direct payment'); END;
CREATE TRIGGER emorva_direct_guard_legacy_spend BEFORE INSERT ON staged_web_connection_spends
WHEN EXISTS(SELECT 1 FROM emorva_direct_test_locks d WHERE d.connection_id=NEW.connection_id)
BEGIN SELECT RAISE(ABORT,'introduction uses direct payment'); END;
-- Repeat eligibility and bind agent revisions at the SQLite write boundary.
CREATE TRIGGER emorva_direct_test_current_context_guard BEFORE INSERT ON emorva_direct_test_receipts
WHEN NOT EXISTS(
 SELECT 1 FROM emorva_direct_test_quotes q JOIN emorva_direct_test_context c ON c.id=q.connection_id
 JOIN emorva_direct_test_locks l ON l.connection_id=q.connection_id AND l.reference=q.reference
 WHERE q.reference=NEW.reference
 AND c.payer_id=json_extract(q.quote_json,'$.payerId') AND c.peer_id=json_extract(q.quote_json,'$.otherMemberId')
 AND c.payer_merchant=q.merchant AND c.peer_merchant=q.merchant
 AND c.payer_agent=json_extract(q.quote_json,'$.recipients[0].agentId')
 AND c.payer_dest=json_extract(q.quote_json,'$.recipients[0].subaccount')
 AND c.payer_rev=json_extract(q.quote_json,'$.recipients[0].revision')
 AND (
  (json_array_length(q.quote_json,'$.recipients')=1 AND c.payer_agent=c.peer_agent AND c.payer_rev=c.peer_rev AND c.payer_dest=c.peer_dest)
  OR
  (json_array_length(q.quote_json,'$.recipients')=2 AND c.peer_agent=json_extract(q.quote_json,'$.recipients[1].agentId')
   AND c.peer_dest=json_extract(q.quote_json,'$.recipients[1].subaccount') AND c.peer_rev=json_extract(q.quote_json,'$.recipients[1].revision'))
 )
)
BEGIN SELECT RAISE(ABORT,'payment requires review'); END;

-- A synthetic receipt never marks an introduction completed, changes member
-- credits/cash, or grants contacts. The held test rail protects against a
-- concurrent settlement, and production requires its own reviewed release.
