-- Preserve legacy closed requests with no historical outcome. New closures set
-- closed_at, state and outcome together in the audited staff transaction.
ALTER TABLE member_support_requests ADD COLUMN outcome TEXT CHECK (
 outcome IS NULL OR (
  state='closed' AND closed_at IS NOT NULL AND (
   outcome='closed_no_action'
   OR (outcome='resolved_separately' AND kind IN ('account_help','safety_help','privacy_access','privacy_correction'))
   OR (outcome='deletion_referred' AND kind='privacy_deletion')
  )
 )
);
