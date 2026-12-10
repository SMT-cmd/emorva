# Free availability in the member workspace

This existing release gate stays off by default. Apply `database/staged/free-availability.sql` before enabling `FREE_AVAILABILITY_ENABLED` in an authorized environment. The website accepts a protected member cookie; the Mini App accepts signed Telegram init. Linked identities use the same member record. The toggle only sets or clears that record's 24-hour opt-in, without creating or reserving credits.

When the gate is on, ordinary member discovery, search receipt replay and new introduction requests all require a current opt-in, in addition to verified adult status, profile discovery permission and the selected intent enabled by the recipient. Pausing or losing eligibility hides the member from new matches; an old reserved row does not override the pause. Existing requests keep their own consent/expiry rules. When the gate is off, discovery and introductory requests retain the previous intent-specific reservation checks. The separate website paid pilot retains its own staging workflow; this change does not activate it.

Test the physical Telegram and standalone website routes before rollout. The local integration fixture verifies website-to-Telegram state, no charge/reserve, paused receipt replay, email-only authorization, denied cross-origin mutation, and member-to-member introduction without a founder.
