# Read-only Paystack stock evidence: test contract only
The pure adapter has no HTTP, credentials, database or checkout imports. It
accepts trusted test packets from a raw-webhook authenticator and an independent
transaction Verify adapter; neither proof label nor merchant ID may come from a
browser payload. Configure only the dedicated, operator-reviewed Emorva TEST
merchant, credential fingerprint, and fee model. Nothing invokes the adapter
in a product route. Tests inject synthetic evidence.

For the first approved fixture, exactly ₦10,000 principal is a prospect of
50,000 canonical credits and not a live award. Signed event and Verify must
match ref, customer code, transaction, capture time, channel, currency, gross
amount and fee. The initialized amount must match the selected fee model;
company stock collection must not use a split or subaccount. The result redacts
customer identity and independently states `settlementProven:false` and
`mayIssueStock:false`. It is not the app's stock receipt envelope.

## What the reviewed source does and does not cover
- Existing operator harness can initialize its explicitly scoped company stock
  TEST fixture and perform generic Verify. The generic Verify intentionally
  projects a limited field set and does **not** expose the synthetic customer
  and no-split evidence needed here. The hosted app stock fixture is separate
  and remains synthetic. Do not substitute operator verification for either
  unsigned member JSON or the stock issuer's atomic authorization.
- Before integrating this contract, pin a reviewed product-owned stock quote to
  the same merchant, synthetic customer, open/expiry window and stable ref.
  Rehearse raw signed success and independent, authenticated Verify from that
  exact merchant, using a narrow provider response projection with code and
  split/subaccount evidence. Establish actual TEST field/channel/fee semantics
  and refund/dispute status; preserve redacted receipts only. No live key or real
  agent/customer data has been inspected.
- Live release also needs the merchant/use-case and domain approved, a live
  server-only credential binding and signed webhook, production schema and
  verified approved-agent/customer/confirmation mappings, independent full
  provider proof (including refunds and reversals), and durable atomic issuance
  keyed by tenant plus provider ID. Preserve existing balances/receipts and
  Founder/manual controls. A TEST fixture is not a paid provider receipt,
  delivery, bank settlement or authority to issue agent credits.
