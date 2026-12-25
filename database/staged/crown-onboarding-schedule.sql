-- Optional dedicated live Crown DB migration. No legacy round/order is modified.
CREATE TABLE IF NOT EXISTS crown_onboarding_schedule (
 round_id TEXT PRIMARY KEY REFERENCES crown_rounds(id),
 onboarding_opens_ms INTEGER NOT NULL,
 closes_ms INTEGER NOT NULL CHECK(closes_ms>onboarding_opens_ms+259200000),
 voting_opens_ms INTEGER CHECK(voting_opens_ms IS NULL OR (voting_opens_ms>=onboarding_opens_ms+259200000 AND voting_opens_ms<closes_ms)),
 selected_by TEXT NOT NULL,
 voting_selected_by TEXT,
 voting_selected_ms INTEGER,
 CHECK((voting_opens_ms IS NULL AND voting_selected_by IS NULL AND voting_selected_ms IS NULL) OR
       (voting_opens_ms IS NOT NULL AND voting_selected_by IS NOT NULL AND voting_selected_ms>=onboarding_opens_ms AND voting_opens_ms>=voting_selected_ms))
);
CREATE TRIGGER IF NOT EXISTS crown_onboarding_schedule_immutable
BEFORE UPDATE ON crown_onboarding_schedule
WHEN OLD.round_id<>NEW.round_id OR OLD.onboarding_opens_ms<>NEW.onboarding_opens_ms OR OLD.closes_ms<>NEW.closes_ms
 OR OLD.selected_by<>NEW.selected_by OR OLD.voting_opens_ms IS NOT NULL
BEGIN
 SELECT RAISE(ABORT,'Crown schedule is immutable');
END;
CREATE TRIGGER IF NOT EXISTS crown_onboarding_schedule_no_delete
BEFORE DELETE ON crown_onboarding_schedule
BEGIN
 SELECT RAISE(ABORT,'Crown schedule is immutable');
END;
