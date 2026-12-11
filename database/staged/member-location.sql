-- Keep older free-text areas intact; collect a separate official LGA going forward.
ALTER TABLE member_profiles ADD COLUMN local_government TEXT;
