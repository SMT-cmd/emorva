# Emorva website-credit recovery — staged only

Related Master Application Builder items: MAB-10-16, MAB-16-04 and MAB-16-05. These are not production-complete.

Apply `database/staged/website-credit-recovery.sql` after operations roles, the staged agent ledger, spend guards and website paid workflow in a disposable D1 or SQLite environment. The paid lab fixture already does this; production does not.

## Expected behavior

1. If a checkout response is interrupted, re-read the authoritative website charge status before retrying. It is read-only and payer-only, and distinguishes not charged, not payable, charged, credits restored and needs review. A missing receipt must never mean success.
2. A confirmed receipt includes an opaque receipt ID, website-credit units and time. It excludes the match's contact, real amounts, refund reasons and private details. A repeat attempt for the same connection returns the same receipt and does not create a new debit.
3. An active Finance operator with an explicit, non-revoked workspace role can reverse a completed website charge only after checking the actual receipt and support case. The Founder role alone is not Finance access. Use a support case reference and a defined reason. The append-only reversal records the reviewer and returns the exact original wallet units once. Retrying the same decision is safe. A conflicting decision is rejected.
4. Reversal atomically cancels the paid interaction and withdraws both stored permissions. No later contact lookup may release the other person's contact, and a previously delivered contact cannot be recalled. A new paid interaction requires a new mutual decision and charge.
5. Finance-only reconciliation lists state/ledger mismatches without changing balances. The view excludes the operator’s own connections and connections whose credits they supplied or whose members they represent as an agent. Do not fix money-related exceptions by editing receipts or ledger rows.

`GET /api/connection-receipt?id=…` remains default-off via `WEBSITE_CREDIT_RECEIPTS_ENABLED`. It uses website cookies only and returns non-cacheable payer-only status without changing records. The Finance workspace uses `GET /api/finance-operations` (with optional `?receipt=…` to locate an older charge) and `POST /api/finance-operations` for a reviewed wallet-credit reversal. The routes need `OPERATIONS_ROLES_ENABLED` and `FINANCE_OPERATIONS_ENABLED`; writes also need `WEBSITE_CREDIT_REVERSALS_ENABLED`. All are off by default. Reads and writes recheck the non-revoked role in the scope of the SQL statement; the reversal trigger rejects conflicted cases and never moves money. Verify the support-case intake and operational review process, role provisioning and D1 failure/failover checks in a pilot before enabling these controls. A wallet credit reversal is **not** a bank refund, a refund of money paid to an agent, or a modification to agent stock. Confirm external payment, refund policy and reconciliation separately. No financial provider calls or money are involved in the tests.


## Member blocks and paid history

Apply the staged member-blocking migration last, after the website-credit, contact, media grant and outbox schemas. With `MEMBER_BLOCKING_ENABLED`, website discovery, profile preview location, inbox, request replay, acceptance, quotes, fresh settlement, and contact reads/grants recheck reciprocal blocking. Unpaid interactions close; existing paid interactions keep their factual ledger and receipt but permanently lose contact access, even after both members remove their blocks. Cancellation and voluntary withdrawal do not notify the other member after a block. The same SQL transaction removes queued website notices and tombstones the old interaction. A block does not refund or erase a historical charge; the separate Finance path adjudicates wallet reversals. Recipient contacts and notices already delivered cannot be recalled.

The reciprocal website tests use a disposable SQLite database with the actual staged migration. They cover blocking in both directions, double block, unblock without revival, paid receipt and Finance reconciliation continuity, and a block committed just before a debit. No live payment, member, or provider data is used.
