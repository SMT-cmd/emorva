# Emorva agent stock: offline test gate only

This adds no API or UI, Worker binding, live database migration, cron, provider
credential, real payment, payout, or refund behavior. Never install the SQL
under `tests/fixtures` in any shared, connected, preview, or production database.
The service requires explicit test-mode configuration and the disposable
fixture marker before touching a test quote or receipt.

Apply the reviewed guarded checkout patch (SHA-256
`456ae49cff6067599e7097997f09c94bd66d08c17320823008b168dea43e4397`)
first. The stock patch uses only its shared reviewed NGN local fee math and
evidence matcher, not its split initialize or direct/wallet context. Run from
the assembled source root with Node 24+:
```sh
EMORVA_EXACT_SOURCE="$PWD" node --test tests/agent-stock-purchase-test-rail.test.mjs
```

- A ₦10,000 pack credits 50,000 canonical ledger credits. Offline quotes support
  whole packs, capped at 20 solely for the test; collection fees are added on
  top and neither inflate credits nor become lot cost basis. Do not treat the
  calculated fee as provider-validated pricing.
- Existing merchant-approved Founder authority and verified active recipient
  agent are required. The service must be called only with server-derived actor
  and customer bindings, and the Founder cannot issue a paid purchase to self.
- Automated stock requires a strict signed-event proof and an independent
  exact capture lookup. Manual confirmation requires the session Founder and a
  pre-existing stock quote whose real reference resolves exactly; a typed
  payment amount, check box, or identifier never creates evidence.
- Reference and account-scoped transaction uniqueness apply across these two
  stock modes. The immutable receipt and append-only inventory lot write occur
  in one SQLite statement. Historical lots remain unchanged. A callback arriving
  late can only settle a payment that was observed paid inside the quoted window.

Before any connected work, implement/review a distinct **single-company** stock
initialize in guarded service transport (no direct-match recipient split) with
server-bound customer/purpose and matching normalized independent verification
fields; cannot substitute current split initializer or a caller-created
receipt. Integrate stock into durable typed route/attempt logic, prioritize
global duplicate capture review across rails, reconcile reversals/disputes and
dependent allocations without rewriting paid lots, reconcile actual merchant
net and provider fee semantics in approved Paystack sandbox, and have the UI
directly read the native agent stock through authorized session. None of this
fixture authorizes a real financial operation.
