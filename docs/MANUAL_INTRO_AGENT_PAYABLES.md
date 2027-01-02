# Manual agent payout fallback (matchmaking only)

This is independently gated and **disabled by default**. The existing approved
Paystack split, Crown and every other merchant remain unchanged. Do not enable
until the Emorva merchant 2159180 has separately obtained written authorization
for collecting the full introduction charge into its own merchant account and
paying agents manually later. A generic live-business or split approval alone
does not establish this permission. Obtain owner release and confirm the
merchant settlement permissions, beneficiary verification and legal/accounting
obligations before activating. No funds may be directed to a different merchant.

1. Deploy the additive, idempotent member-D1 migration
   database/staged/website-paystack-manual-introductions.sql after existing
   recruiter split, direct founder and network scope migrations.
2. Keep the existing introduction approval flags and bindings unchanged.
   Add the four non-secret manual settings to the existing validated EMORVA_AGENT_RELEASE_CONFIG JSON (preserve every existing key; individual overrides remain supported). Set EMORVA_PAYSTACK_INTRO_MANUAL_SCHEMA=ready only after schema checks.
   Keep EMORVA_PAYSTACK_INTRO_MANUAL_COLLECTION,
   EMORVA_PAYSTACK_INTRO_MANUAL_OWNER_APPROVAL and
   EMORVA_PAYSTACK_INTRO_MANUAL_PROVIDER_APPROVAL unset until approved.
3. Verify the already selected immutable owner cash pricing:
   same network NGN 5,000 = NGN 4,500 agent + NGN 500 platform gross;
   cross network NGN 7,000 = NGN 3,150 each agent + NGN 700 platform gross.
   Those exact amounts are required; provider fees reduce platform gross.
   Full verified-provider split is preferred; fallback applies only when
   a required verified binding is missing, never on provider verification
   timeout/mismatch. If one agent has a binding and the other has none,
   the complete charge is collected directly once and both payables are
   manual. Reservation route remains unchanged if bindings later become ready.
4. Founder-only Agents desk shows verified outstanding payables, review
   holds, externally recorded settlements and unreleased pending/review orders.
   A verified capture is not proof of merchant settlement. Before paying,
   independently check the merchant funds are available and the beneficiary's
   correct bank account/KYC using authorized records. After a completed exact
   transfer, record its unique external reference and explicit attestation.
   This action is recordkeeping, not automated proof of bank settlement and
   does not initiate transfers. One external transfer per payable; never
   duplicate transfers because of a UI timeout. Platform gross is not
   merchant balance or net revenue. Unreleased review orders are not income.
5. Refund/dispute/reversal holds freeze further disclosure and new settlement
   records and prevent recapture from regranting. An already recorded transfer
   is marked settled-review for separately reconciled recovery; if an external
   transfer actually happened before a hold but was never recorded, reconcile
   that exception manually, never initiate another transfer or override holds.

Rollback: disable manual collection and both approval gates, preserve schema
ready for reading/reconciling already reserved orders. Do not remove migration
tables or disable reads while orders exist; an older code rollback cannot show
manual receipts or release their contact exchange. New migration's cross-route
guards still prevent parallel checkout/wallet/free release. Restore code capable
of draining manual orders before processing remaining provider events.
No production migrations, live charges, external transfers or approval checks
were performed in local testing.
