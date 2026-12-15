# Emorva Paystack operator sandbox harness
**Off by default.** This CLI can make explicit requests to Paystack's TEST API;
it never changes the Emorva app, its D1 database, wallet/stock balances, or a
provider dashboard. Running it without affirmative flags exits without a
network call. Normal public and mock app routes are unchanged.

## Preconditions
1. Paystack must first confirm the dedicated Emorva merchant and disclosed
   allowed business scope. Use that business's TEST tab and reviewed test
   subaccounts only. Never copy GetMyResult or live keys into this harness.
2. A trusted operator configures the Emorva test merchant ID, approved test
   review reference, the exact bound server-held TEST key and its independently
   calculated SHA-256 fingerprint. If possible use a restricted test credential
   scoped to initialize/verify. A fingerprint attests the expected binding; the
   response does not independently attest account ownership. Store the secret
   in an environment binding, never in shell arguments/chat or this package.
3. Use a dedicated private already-created local directory mode 0700. Its
   `emorva-paystack-sandbox.sqlite` ledger must never be the app database.
   It records only attempted reference and checkout URL so retries can verify
   rather than create another payment. No claim rows may be removed.
4. Check the actual Emorva TEST dashboard fee setting. One mode per attempt:
   dashboard pass-on `on` sends the base; `off` uses app gross-up. Do not use
   mixed modes. Standard Nigerian domestic fee is only a preview pending an
   observed Paystack result for the actual merchant and channel.

## Operator variable names (no credentials included)
`EMORVA_PAYSTACK_SANDBOX_OPERATOR_ACK=EMORVA_TEST_ONLY`,
`EMORVA_PAYSTACK_TEST_PROJECT=emorva-paystack-sandbox`,
`EMORVA_PAYSTACK_TEST_MERCHANT_ID`, `EMORVA_PAYSTACK_TEST_REVIEW_REF`,
`EMORVA_PAYSTACK_TEST_KEY`, `EMORVA_PAYSTACK_TEST_KEY_SHA256`,
`EMORVA_PAYSTACK_TEST_STATE_FILE`, `EMORVA_PAYSTACK_TEST_DASHBOARD_PASS_FEES`
(`on` or `off`), `EMORVA_PAYSTACK_TEST_BUYER_EMAIL` (example.test only).
Direct rails also require `EMORVA_PAYSTACK_TEST_AGENT_A`, and wider requires a
distinct `EMORVA_PAYSTACK_TEST_AGENT_B`.

## Commands after approval and test binding
Only the operator should run these. Use a different fixture operation ID per
case and retry with the same ID after ambiguity. Never use a real card, bank
transfer or customer identity; use Paystack's officially supported TEST
substitute for an approved local channel. If the sandbox cannot exercise
local transfer or flat split, record that limitation rather than changing
channel or switching to live:
`node scripts/paystack-emorva-test-harness.mjs --run-emorva-sandbox-test direct-local local-001`
`node scripts/paystack-emorva-test-harness.mjs --run-emorva-sandbox-test direct-wide wider-001`
`node scripts/paystack-emorva-test-harness.mjs --run-emorva-sandbox-test agent-pack stock-001`
`node scripts/paystack-emorva-test-harness.mjs --run-emorva-sandbox-test verify wider-001`

The official TEST checkout URL is an operator-only output. Verify returns a
redacted selected field set, not a settlement decision. `agent-pack`
initializes one company payment, deliberately with no agent subaccount/split,
and does not award inventory. Compare signed webhook against independent Verify:
amount, requested amount, fees, channel, merchant, reference and provider ID.
Inspect exact split formula and actual shares for direct payment and absence of a
split on company stock; confirm webhook provider mode and review refunds,
disputes, duplicate and out-of-order events. Keep redacted excerpts only.
Wallet top-up and wallet-spend are separate: this CLI does not wire or activate
either, and a TEST result does not authorize a live deployment.

References: https://paystack.com/docs/api/transaction/
https://paystack.com/docs/developer-tools/api-keys/
https://support.paystack.com/en/articles/2130306

### Read-only wallet capture evidence
Do not initialize a wallet transaction with this harness. If the approved
Emorva TEST business already has an operator-approved synthetic wallet
collection with a unique `wf-test-…` reference, run:
`node scripts/paystack-emorva-test-harness.mjs --run-emorva-sandbox-test verify-wallet-topup wf-test-wallet-fixture-000001`.
The example is not a real transaction. The operator must bind the existing
fixture reference in `EMORVA_PAYSTACK_TEST_APPROVED_WALLET_REFERENCE`,
the exact synthetic customer in `EMORVA_PAYSTACK_TEST_WALLET_CUSTOMER_CODE`,
and its `example.test` buyer email as above. The fixture is a ₦5,000 NGN
principal via a local bank-transfer test channel; no arbitrary merchant,
amount, channel or customer scanning is supported. This command makes
at most one Verify GET and will not open the local attempt-history database.
A successful observation confirms the test capture's requested and gross
amounts, fee mode, and absent split/subaccount fields. Missing or unexpected
evidence fails closed; do not infer support from public example JSON. A TEST
capture is not bank settlement or authorization to post wallet credits.
Store only redacted output and compare with separately authenticated test
webhook evidence. The harness does not create or update customers, start a
wallet transaction, fund an account, send real payments, or change any ledger.

### Outside this harness: remaining live wallet work
The source's cash-wallet and wallet-spend route implementations remain
synthetic-only and require private test host/DB guards. Actual release still
needs approved Emorva merchant/channel and exact test field proof; a real
server-only production checkout route and DB migration; authenticated webhook
and independently verified capture tied to an immutable payment intent; and
first funded settlement reconciliation with exact principal separated from
Paystack fee. Build current consent/rail ownership constraints into the
production transaction boundary, preserve historical credit receipts, and
verify unconfirmed, duplicate, refund and dispute handling with release gates.
After-spend agent payables need an approved settlement/transfer path, reconciled
reserve and reviewed destination revisions before being marked paid. Nothing
here provisions that capability. DVA is a separate provider approval/feature.
