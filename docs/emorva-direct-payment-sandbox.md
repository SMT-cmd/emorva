# Emorva direct payment sandbox
This code is a synthetic test, not a production payment integration. Default
checkout still uses the existing credits flow. No payment provider or production
database is reached by this draft. Spend-only wallet work is separate and is not
offered in this UI.

## Test-only pins
- Use a dedicated non-production `*.pages.dev` hostname with a disposable D1
  copy of the base schema. Configure `EMORVA_DIRECT_TEST_ORIGIN` to that exact
  origin, `EMORVA_DIRECT_ENV=isolated`,
  `EMORVA_DIRECT_TEST_TRANSPORT_KIND=synthetic-fixture-only` and
  `EMORVA_DIRECT_TEST_ENABLED=true` only in that fixture environment.
- The Vite client requires `VITE_EMORVA_DIRECT_TEST_CHECKOUT=true` and
  `VITE_EMORVA_DIRECT_TEST_ORIGIN` matching the same non-production origin.
  The authenticated capability must also confirm that the payer's introduction
  is eligible before the alternative is shown. Never set these on production.
- Test only: stage `tests/fixtures/direct-payment-draft.sql`,
  `direct-payment-context.sql`, and `paystack-attempt-history.sql`; they are
  deliberately outside the production migration list. Seed test-only consent,
  destination revisions and allowed ordinary introduction categories.
- Use a fixture merchant label and fixture-only webhook signing inputs scoped to
  that exact test merchant, plus a `DIRECT_TEST_TRANSPORT` service binding that
  implements the deterministic mocks. No Paystack credential is needed. The
  adapter strips all auth before passing internal fixture requests.
- Pin `EMORVA_DIRECT_TEST_PRICING` to a versioned test policy: local base
  500000 kobo, wider base 600000 kobo, platform 100000 kobo; Nigerian NGN
  bank-transfer standard tariff; exactly one fee mode. The founder confirmed
  the base prices. For provider auto-pass use the base amount only. App markup
  mode is mutually exclusive and requires dashboard pass-on off.
- Fixture webhook handling verifies raw signed bytes, merchant and mode, then
  matches independently looked-up amount, fee, reference and split. Only the
  same-origin synthetic preview is navigable by the browser.

## Required before any real Paystack wiring
1. Confirm Paystack's own approval for the exact merchant, website, business
   model, offer scope, and settlement use. Describe actual services accurately;
   this route does not accept any sexual-category or legacy joint request.
2. Pin the reviewed merchant integration ID, credential type/fingerprint,
   mode-specific signing keys and exact callback/webhook endpoints without
   exposing secrets; test and live configurations must remain separate.
3. In the real approved Paystack sandbox, verify the Nigerian payment channel
   and current fee settings. Capture redacted evidence of the hosted quote and
   actual fields `amount`, `requested_amount`, `fees`, `channel`, currency,
   sign mode, ID and reference. The listed assumed fees are only a standard
   preview until provider rounding and amount basis are independently proven.
4. Verify the signed flat split envelope: provider fee, main merchant net and
   each subaccount's final amount. Match an independent Verify result. Confirm
   actual verified settlements separately; capture is not a bank settlement.
5. Prove which authentic refund/dispute events arrive and how they identify the
   original transaction, including out-of-order, duplicate, late and lost
   callbacks. Unverified cases must stay on hold, with no contact unlock.
6. After the above, integrate real hosted redirect and an approved database
   migration; rehearse mutual consent, age, block/revocation, legacy credit
   replays, exclusive payment choice, credits recovered, and release rollback.
   This draft does not implement production contact disclosure or enable payouts.

### Paystack refunds
The isolated receiver recognizes signed TEST refund events using the original
`data.transaction_reference`. Configure `EMORVA_DIRECT_TEST_PAYSTACK_INTEGRATION_ID`
to the Paystack integration number independently verified for this test merchant.
A signed refund with that exact merchant/mode/integration, NGN and valid partial
or full amount places one durable review hold. No callback releases the hold or
settles a refund; independent reconciliation is required. The Paystack
[refund lifecycle](https://paystack.com/docs/payments/refunds/#listen-to-notifications)
example was adapted for tests; no provider webhook was sent or observed.
