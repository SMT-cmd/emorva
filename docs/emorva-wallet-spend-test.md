# Spend-only wallet: synthetic accounting, not a disbursement tool

Base: Emorva main 1920227 with reviewed guarded test transport patch. The new
wallet-spend library is only imported by the isolated test route. Its SQL belongs in
`tests/fixtures`, and all member, payer, merchant, destination and settlement
events in the suite are synthetic. There are no member withdrawals, new
developer credentials, DVA, provider money operations or UI switches.

- A signed/verified collection's funding receipt remains pending until a trusted
  settlement adapter proves independently reconciled principal for the same
  Emorva merchant, original payment, amount and currency. Gateway fees and
  legacy/manual agent credits do not acquire cash principal. In production use
  a unique provider settlement item ID or a stable payout+item identifier;
  multiple payment items can share a payout batch.
- An eligible member may request a short-lived, immutable introduction quote.
  Only the authenticated requester may consume it, and both verified adults must
  have genuinely approved and remain unblocked; member bindings and the
  reviewed agent destination revisions are rechecked at the write boundary.
- One SQLite insert is the lock, debit, and source for derived payable journal
  rows. It completes the disposable introduction in the same transaction.
  Merely reading this wallet quote cannot block another rail. A direct attempt
  or still-active legacy quote/spend bars the wallet debit; a wallet winner
  blocks later direct and legacy claims. Legacy receipts retain original terms
  and neither historical credits nor sponsored credits become cash-backed.
- ₦5,000 inside the same agency gives ₦4,000 payable and ₦1,000 platform
  principal. Across agencies, new wallet quotes/spends are unavailable:
  the approved route is direct Secure payment (₦6,000 base with ₦2,500 to
  each agent and ₦1,000 platform principal). Old wallet test receipt records
  remain visible and immutable, but a pending cross-agent wallet quote cannot
  be used. Both the current assignments and exact local principal are rechecked
  at the SQL write boundary. All calculations are integer kobo. Funds that have cleared can be
  used once; payables are not cash payouts and no transfers occur.
- An authoritative full reversal moves all affected member/merchant
  payable rows to conservative finance review and prevents more cash spending
  before manual reconciliation. It never silently debits or reverses legacy
  credits or deletes completed receipts. Verified partial/uncertain reversals can be placed on an explicit conservative
  hold through the offline reconciliation boundary; the default test transport
  does not promote its review response to any production action.

## Future payout evidence, not an implemented live feature
A real dispatch first requires provider approval of Emorva's stored-value
and agent-transfer use case, reviewed current recipient/revision, binding
reconciled cleared funding and chargeback reserve, plus a uniquely referenced
payable and fee allocation. A payout record must be auditable: immutable
payable ID (connection, merchant, recipient, NGN principal), source settlement
item, recipient revision, transfer attempt ID and provider reference, verified
outcome/time, reconciliation status and separate bank settlement confirmation.
Use only references and verified amounts, never log raw bank identities or
secrets. A timed-out/unknown attempt is lookup-only pending evidence; do not
submit a second payment. A chargeback puts unresolved agent items on finance
hold, with compensation through explicit reviewed adjustments after evidence.
Only an independently confirmed payment may be shown as paid. None of the
above authorizes dispatch, demonstrated transfers, retroactive commissions,
cash withdrawal, or balances falling back to pre-paid credits.

## Synthetic HTTP and wallet choice
The separate test-only wallet-spend route requires an exact private
`emorva-wallet-test-*.pages.dev` origin, an explicit runtime flag and merchant,
and an exact marker row seeded in the same synthetic DB used by all three test
rails. The normal DB does not qualify. Both confirmed member session and
current settled test balance are checked before exposing a choice or issuing
a quote, then the transaction rechecks consent, payment-rail ownership and
sufficient backing. A confirmed request cannot change the amount or target
connection. Receipts and pending review survive reload; uncertain attempts
stay on the same rail and can only retry the same quote once shown unrecorded.
The UI needs a separate frontend flag for the identical origin and does not
refresh/unlock contacts or call any agent payout. Hosted-top-up tests retain
their original separate binding; the shared checkout rehearsal is seeded
from the existing offline reconciled-funding adapter, not a real account or
live wallet. No production schema, permission, UI flag or provider setting was
activated.
