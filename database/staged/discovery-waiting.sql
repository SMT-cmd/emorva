-- Only new, explicitly submitted preferences enter this queue. A pause never creates a row.
CREATE TABLE IF NOT EXISTS discovery_waiting(member_id TEXT PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE);
CREATE TRIGGER IF NOT EXISTS discovery_preference_saved AFTER INSERT ON discovery_waiting
BEGIN
 UPDATE member_profiles SET visibility='discovery',permits_invites=1
 WHERE member_id=NEW.member_id AND visibility='hidden' AND length(trim(public_name))>=2 AND age_years BETWEEN 18 AND 99
 AND EXISTS(SELECT 1 FROM members WHERE id=NEW.member_id AND status='active' AND adult_assurance_status='passed' AND COALESCE(identity_status,'')<>'rejected' AND COALESCE(telegram_user_id,'')<>'')
 AND EXISTS(SELECT 1 FROM member_intents WHERE member_id=NEW.member_id AND enabled=1);
 DELETE FROM discovery_waiting WHERE member_id=NEW.member_id AND EXISTS(SELECT 1 FROM member_profiles WHERE member_id=NEW.member_id AND visibility='discovery');
END;
CREATE TRIGGER IF NOT EXISTS discovery_member_ready AFTER UPDATE OF status,adult_assurance_status,telegram_user_id,identity_status ON members
WHEN EXISTS(SELECT 1 FROM discovery_waiting WHERE member_id=NEW.id)
BEGIN
 UPDATE member_profiles SET visibility='discovery',permits_invites=1
 WHERE member_id=NEW.id AND visibility='hidden' AND length(trim(public_name))>=2 AND age_years BETWEEN 18 AND 99
 AND EXISTS(SELECT 1 FROM members WHERE id=NEW.id AND status='active' AND adult_assurance_status='passed' AND COALESCE(identity_status,'')<>'rejected' AND COALESCE(telegram_user_id,'')<>'')
 AND EXISTS(SELECT 1 FROM member_intents WHERE member_id=NEW.id AND enabled=1);
 DELETE FROM discovery_waiting WHERE member_id=NEW.id AND EXISTS(SELECT 1 FROM member_profiles WHERE member_id=NEW.id AND visibility='discovery');
END;
CREATE TRIGGER IF NOT EXISTS discovery_preference_clear AFTER UPDATE OF visibility,permits_invites ON member_profiles
BEGIN DELETE FROM discovery_waiting WHERE member_id=NEW.member_id; END;
