# Emorva website-credit recovery — staged only

Related Master Application Builder items: MAB-10-16, MAB-16-04 and MAB-16-05. These are not production-complete.

Apply `database/staged/website-credit-recovery.sql` after the staged agent ledger, spend guards and website paid workflow in a disposable D1 or SQLite environment. The paid lab fixture already does this; production does not.

## Expected behavior

1. If a checkout response is interrupted, re-read the authoritative website charge status before retrying. It is read-only and payer-only, and distinguishes not charged, not payable, charged, credits restored and needs review. A missing receipt must never mean success.
2. A confirmed receipt includes an opaque receipt ID, website-credit units and time. It excludes the match's contact, real amounts, refund reasons and private details. A repeat attempt for the same connection returns the same receipt and does not create a new debit.
3. An active founder can reverse a completed website charge only through a trusted service and only if `WEBSITE_CREDIT_REVERSALS_ENABLED` is explicitly on. Use a support case reference and a defined reason. The append-only reversal records the reviewer and returns the exact original wallet units once. Retrying the same decision is safe. A conflicting decision is rejected.
4. Reversal atomically cancels the paid interaction and withdraws both stored permissions. No later contact lookup may release the other person's contact, and a previously delivered contact cannot be recalled. A new paid interaction requires a new mutual decision and charge.
5. Founder-only reconciliation lists state/ledger mismatches without changing balances. Do not fix money-related exceptions by editing receipts or ledger rows.

`GET /api/connection-receipt?id=…` is the only new website route: it is default-off via `WEBSITE_CREDIT_RECEIPTS_ENABLED`, uses website cookies only, and returns non-cacheable payer-only status without creating or mutating any records. No reversal route or founder UI is added. Wire any future mutation with a verified website session, derive actor IDs on the server, and add operational support review and D1 failure/failover checks before enabling a pilot. A wallet credit reversal is **not** a bank refund, a refund of money paid to an agent, or a modification to agent stock. Confirm external payment, refund policy and reconciliation separately. No financial provider calls or money are involved in the tests.
