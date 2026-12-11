# Member help and privacy requests

The member account can file and track a support request. Staff roles are checked again when a request is closed; only delegated Trust & Safety reviewers can see the queue, and they cannot handle their own requests. Each closure is recorded in the audit log.

1. Apply `database/staged/member-support.sql` through the normal D1 migration process.
2. Enable `MEMBER_SUPPORT_ENABLED=true` with `OPERATIONS_ROLES_ENABLED=true` after staffing the queue. Do not use the queue as an emergency response channel.
3. Complete requests using the approved support process. Verify identity before disclosing or deleting data. Do not close the request until the member has received the outcome through a verified channel. A closed ticket does not run a deletion or alter an account, wallet, or ledger.
4. The legal operator must set notice, escalation, retention and deletion rules before live activation. Do not ask members to send IDs, access codes, passwords, or payment screenshots in this workflow.
