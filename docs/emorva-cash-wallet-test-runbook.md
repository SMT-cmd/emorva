# Cash-funded wallet: offline foundation only

This patch does not activate a feature, call Paystack, create virtual accounts,
make a balance withdrawable, send agent payments, or change the existing credit
checkout. The disposable SQL is physically separate from production migration
folders; no HTTP route imports it. Run:
`node --test tests/cash-wallet-test-rail.test.js`.

## Separate the three paths
- **Existing credits:** retain original balance lot, settlement terms and receipt.
- **Direct Paystack:** multiple subaccounts can share the settlement of the
  connection transaction itself, once the two agent assignments are authoritative.
- **Paystack wallet funding:** a top-up occurs before the final recipient is known
  and cannot acquire the eventual connection split retroactively. Record cash
  funding pending separately. Before any spend is enabled, require reconciled
  merchant cash, refund/chargeback reserves, exact locked same/wider quote, a
  single payment-rail winner, and an atomic wallet debit plus agent payable
  journal. A separate reviewed transfers or off-platform settlement process
  must discharge those payables with unique references and follow-up verification.
  Neither a top-up nor a payable proves a bank payout. Units aren't cash-outable.

## Deployment gates
1. Use an approved and separate Emorva merchant profile; confirm the accurate
   ordinary dating/friendship use case with Paystack and disclose relevant legacy
   catalogue before approval. Don't reuse school or other product credentials.
2. Verify signed raw webhook data and server-side provider transaction against
   the expected merchant, environment, immutable quote, amount, currency,
   provider customer, and one-time transaction ID. Pending funding is not
   spendable. Reject all over/underpayments, and reconcile late/partial events.
3. Confirm stored-value, future agent-transfer and refund/chargeback flows with
   the provider and obtain appropriate compliance review before activation.
   Authoritative refunds, unknown or partial reversals, and unsettled deposits
   need a production queue and bounded recovery. This fixture demonstrates a
   full-refund hold; it is not an automatic refund dispatcher.
4. DVA is not required for initial hosted checkout tests. Paystack's DVA docs
   require a registered and successfully live merchant and customer assignment,
   with identity validation where required. If separately approved, bind customer
   and DVA IDs server-side and handle independent, repeated, and unmatched
   deposits; do not treat an account assignment or transfer notification as
   final payment, disclose raw banking identifiers, or enable now.
5. Rehearse actual approved Paystack test events, duplicate delivery,
   reconciliation, chargebacks, stale/changed consent and assignments, retries
   and failed settlements before release.

Official documentation: https://paystack.com/docs/payments/dedicated-virtual-accounts/
; https://paystack.com/docs/payments/verify-payments/
; https://paystack.com/docs/payments/multi-split-payments/
; https://paystack.com/docs/transfers/how-transfers-work/
; https://paystack.com/docs/payments/refunds/.

## Dormant HTTP rehearsal
The Pages test route is disabled by default and hard-pinned to a specifically
configured isolated Pages origin, Emorva test tenant, separate synthetic D1
binding and a mock-only transport. It uses the existing website session
verification against the isolated DB, checks active adult-assured membership
and looks up the test customer server-side. It authenticates the exact webhook
bytes, cross-checks the signed event against the mocked verification response
and stores one pending immutable receipt. Test initialization does not emit a
real payment URL. The provider event envelope used by the synthetic adapter is
not proof of live Paystack signal shape. No balances become spendable.

## Legacy credits and later reconciliation
Do not reclassify historical agent/manual credits as cash-funded, reprice existing
receipts, give historic credit spends a new cash commission, or edit the legacy
checkout gate. For a future approved cash-wallet spend, lock to a settled cash
lot (match business/verified receipt/currency/settlement evidence less reversals),
lock one session and pricing version against the direct/legacy checkout winner,
and atomically record debit, per-agent payable and platform entry in kobo.
Maintain a distinct eligibility and money-movement hold until finance confirms
agent identity, current destination, available cleared backing, and processor
approval. A settlement runner must attribute each payout to immutable payable
and signed bank/provider result, reject cross-tenant destination changes, and
never issue a fresh transfer while the outcome of the prior reference is
unknown. Reconcile provider payout, confirmed bank settlement, fees and chargeback
offsets independently. Never report a top-up, payable, or requested transfer as
'paid to agent'. No automatic future scope or retroactive payout is included.
