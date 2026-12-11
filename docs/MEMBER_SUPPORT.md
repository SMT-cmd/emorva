# Member help and privacy requests

A signed-in member can file and track their own request. Only delegated Trust & Safety reviewers can see the queue, and they cannot handle their own requests. Staff roles are checked again when a request is closed. Each closure records the selected outcome in the audit log in the same transaction.

1. Apply `database/staged/member-support.sql`, then `database/staged/member-support-outcomes.sql` through the normal D1 migration process. The outcome migration is additive; old closures have no recorded outcome, not a guessed result.
2. Enable `MEMBER_SUPPORT_ENABLED=true` with `OPERATIONS_ROLES_ENABLED=true` only after staffing the queue. Intake checks for an active, delegated reviewer other than the requester before accepting new requests; the queue becoming unstaffed does not remove the member’s existing ticket history while the feature remains enabled. Do not use the queue as an emergency response channel.
3. Follow the approved support process before selecting an outcome and closing. Verify identity before any separate disclosure or deletion. Members see only their own structured outcomes in their account; no staff names, private details, arbitrary notes, or email notifications are generated.
4. For a deletion request, the available outcomes are no action taken or referral for separate review. Never use closure as a deletion confirmation. This flow does not delete an account or change an account, wallet, or ledger.
5. The legal operator must set notice, escalation, retention and deletion rules before live activation. Do not ask members to send IDs, access codes, passwords, or payment screenshots in this workflow.
