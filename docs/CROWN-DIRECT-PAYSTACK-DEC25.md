# Crown direct Paystack release checklist — December 2026

This candidate is not itself authorization to collect money. December 22 provider correspondence excluded paid voting from initial Emorva approval. Obtain **separate written approval for this exact paid-vote use case and updated NGN 50 price** before accepting money. Direct introductions are a different use case. No practice entries, manual votes, simulated counts, or seeded payment records may appear publicly.

## Database and provider gates

- Review and apply crown-build-wave-live.sql and crown-direct-paystack.sql only to a dedicated Crown live D1 database, bound as CROWN_BUILD_WAVE_DB. Never apply to the main member DB or preview DB. Preserve prior Build Wave orders and drain callbacks; use a reviewed empty round, not practice data.
- Configure CROWN_PAYMENT_ROUTE=paystack-direct, CROWN_DIRECT_PAYSTACK_SCHEMA=ready and exact merchant EMORVA_PAYSTACK_MERCHANT_ID=2159180. Route signed raw-body Paystack events through the single shared /api/paystack-events dispatcher; never expose the internal handler directly.
- Explicit separate public gates: CROWN_DIRECT_PAYSTACK_PUBLIC=approved, CROWN_DIRECT_PAYSTACK_OWNER_RULES=approved, CROWN_DIRECT_PAYSTACK_PRIZE_FUNDED=approved. These permit free entries without payment credentials. Obtain actual organizer-funded prize proof and owner-approved published rules first.
- Only once written separate paid-Crown approval is received, operational reconciliation/late-payment/refund/dispute procedures are staffed, and isolated provider acceptance tests have passed, set CROWN_DIRECT_PAYSTACK_PROVIDER_APPROVAL=approved, CROWN_DIRECT_PAYSTACK_RISK_OPERATIONS=approved, CROWN_DIRECT_PAYSTACK_COLLECTION=approved and EMORVA_PAYSTACK_ENABLED=approved. Existing verified direct merchant secret and a distinct random CROWN_DIRECT_PAYSTACK_EMAIL_SECRET must be injected securely, never in source or correspondence.
- Put the actual SHA256 digest of the exact published owner-approved UTF-8 rules in CROWN_DIRECT_PAYSTACK_RULES_SHA256. Create the christmas-2026 round with actual publication timestamp on December 25 WAT; do not claim entry or voting was open earlier. Set exclusive closes_ms to 2026-12-31T23:00:00Z. Publish rules and round atomically; no countdown claim before these exist.
- Confirm hosted Checkout may remain available past the app deadline; require provider-supported expiry or staffed reconciliation and refunds for late captures. The backend holds late payments and never counts them. Disable collection while approval or operational evidence is missing.
- The dedicated ledger keeps immutable order amounts and rules digest, independently verifies Paystack captures, binds transaction IDs uniquely, removes votes from refunded/disputed payments and records full independently verified refunds. Partial/ambiguous refunds and chargebacks remain review holds requiring human operator action.
- Review all entry publication approvals, adult verification, support and fund reservation; perform hosted smoke verification before opening public entry. Do not execute a live charge for testing without explicit separate approval.

## Draft rules for owner's approval (not yet published)

Entry for verified adult women is free. Approved entrants must consent to public contest photo and published rules; withdrawal removes the entry and prevents additional voting. Supporters are verified adults, buy whole votes only, cannot vote for their own entry, receive no monetary prize and purchase no contact/access rights. Only independently verified on-time payments count. Unverified, late, refunded or disputed payments do not count.

The following four lines must appear exactly in the approved published rules:

Voting closes: 31 December 2026 at 23:59:59 WAT (1 January 2027 at 00:00 WAT exclusive).
Voting price: NGN 50.00 per vote; 2 to 1,000 whole votes per checkout.
Contest qualification: 1500 confirmed on-time votes.
Organizer-funded fixed prize: NGN 100000.00.

Proposed winner rule: highest qualifying independently reconciled total wins; any tied leaders share the fixed organizer-funded prize equally. Owner must approve the tie procedure, no-qualifier disposition, timing of review and prize delivery, cancellation/refund policy and public support contact before rules are published. No winner or payout before final reconciliation. Paid voting may open only after separate written provider approval and operational clearance; free entry may open independently if rules and prize gates are met.

Vote proceeds are not split at checkout. Any approved agent recruitment pool is a separate review once refunds, provider fees, fixed prize, direct campaign costs and dispute reserves are reconciled; one shared 15% of positive surplus, proportional to independently qualifying verified recruited entrants, not 15% each. Owner must independently approve the threshold and public rules. Existing review calculator never authorizes payout and refuses incomplete reconciliation.
