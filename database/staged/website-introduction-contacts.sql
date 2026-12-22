-- Apply after the v1 introduction exchange, member blocking and staged website joint checkout.
-- A consent is specific to one introduction and holds only encrypted, user-selected contact details.
CREATE TABLE IF NOT EXISTS staged_intro_contact_bundles(
 connection_id TEXT NOT NULL REFERENCES staged_intro_exchanges(connection_id) ON DELETE CASCADE,
 member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 value_encrypted TEXT NOT NULL CHECK(length(value_encrypted) BETWEEN 20 AND 800),
 value_iv TEXT NOT NULL CHECK(length(value_iv)=16),
 shared_at TEXT NOT NULL DEFAULT(datetime('now')),
 PRIMARY KEY(connection_id,member_id)
);

CREATE TRIGGER IF NOT EXISTS staged_intro_contacts_participant_insert
BEFORE INSERT ON staged_intro_contact_bundles
WHEN NOT EXISTS(SELECT 1 FROM introduction_requests i WHERE i.id=NEW.connection_id
 AND NEW.member_id IN(i.requester_id,i.recipient_id))
BEGIN SELECT RAISE(ABORT,'invalid contact consent'); END;

CREATE TRIGGER IF NOT EXISTS staged_intro_contacts_preserve_pair
BEFORE UPDATE ON staged_intro_contact_bundles
WHEN OLD.connection_id<>NEW.connection_id OR OLD.member_id<>NEW.member_id
BEGIN SELECT RAISE(ABORT,'invalid contact consent'); END;

CREATE TRIGGER IF NOT EXISTS staged_intro_contacts_purge_on_block
AFTER INSERT ON member_block_closed_interactions
BEGIN DELETE FROM staged_intro_contact_bundles WHERE connection_id=NEW.introduction_id; END;

CREATE TRIGGER IF NOT EXISTS staged_intro_contacts_purge_on_reversal
AFTER INSERT ON staged_web_credit_reversals
BEGIN
 DELETE FROM staged_intro_contact_bundles
 WHERE connection_id=(SELECT connection_id FROM staged_web_connection_spends WHERE id=NEW.spend_id);
END;

CREATE TRIGGER IF NOT EXISTS staged_intro_contacts_purge_on_close
AFTER UPDATE OF state ON introduction_requests
WHEN NEW.state IN ('cancelled','declined','expired')
BEGIN DELETE FROM staged_intro_contact_bundles WHERE connection_id=NEW.id; END;

-- Enforce contact readiness in the same database statement that creates the
-- canonical debit. A withdrawal after any quote or server check cannot race it.
CREATE TRIGGER IF NOT EXISTS staged_intro_contacts_required_for_spend
BEFORE INSERT ON staged_web_connection_spends
WHEN EXISTS(SELECT 1 FROM staged_intro_exchanges x WHERE x.connection_id=NEW.connection_id)
 AND NOT EXISTS (
  SELECT 1 FROM introduction_requests i
  JOIN staged_intro_contact_bundles a ON a.connection_id=i.id AND a.member_id=i.requester_id
  JOIN staged_intro_contact_bundles b ON b.connection_id=i.id AND b.member_id=i.recipient_id
  WHERE i.id=NEW.connection_id
 )
BEGIN SELECT RAISE(ABORT,'Both members must save their contact details before payment.'); END;
