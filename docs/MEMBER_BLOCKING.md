# Self-service member blocking
MAB 11-08, 15-06, 15-09, 15-10, 16-04 and 16-08 release work. A member can block a profile they saw recently or a participant in one of their own requests. No staff approval or blocker-identifying notice. Only the blocking member can remove their own block. Reporting is independent and available for eligible past interactions.

Install `database/staged/member-blocking.sql` last after the base schema, contact consent, website spend/outbox, and private media grant schemas. Set `MEMBER_BLOCKING_GUARDS_REQUIRED=true` in the tested environment before allowing new blocks; only then enable `MEMBER_BLOCKING_ENABLED` after acceptance. Turning off the creation controls keeps reciprocal guards and members’ management screen available. Never turn off the durable guards or roll back to a guardless build after blocks have been created. Keep all served routes on the same configuration.

Verify before launch:
- Before interest: both profiles disappear from fresh and saved discovery, no new requests, no notices; either member with eligible history may still report.
- After acceptance and before debit: a stored quote cannot charge; no notice or private contact or media can be released. Concurrent writes must fail closed in the database.
- After settlement: future access is revoked, without erasing the payer receipt or changing the ledger. Finance can still reconcile.
- Unblock: previously blocked interactions remain closed; no restored consent, old charge quote, or notice. A future interaction starts from scratch if both accounts are still eligible.
- Privacy: never promise to retract material a person already saw or saved. Hide blocked profile data from the block management screen.

This is review-stage code and fixture evidence. No live schema or flag changes are implied.
