# Crown production checklist

The public Emorva hosts do not serve practice rounds. The retained practice preview is not the real competition. Practice entries, photos and vote totals must never be copied into a live round. The production copy remains closed unless a real round is available.

Existing Crown checkout accepts only the test credential and rejects it on the public Emorva hosts. Adding a Kora key is not a launch switch.

Before opening a real round:
- Confirm whether voting is free or paid and approve the entry, pricing, prize, result, ties, late-payment, refund and reversal rules. If paid, obtain Kora's approval for this use on SLT Trade Hub trading as Emorva, separately from an account signup acknowledgement.
- Provision a separate production Crown database and payment ledger. Never reuse practice votes or sandbox receipts. Require explicit contestant publication consent.
- For paid votes, implement a separate live-only provider configuration and secret. Do not paste it in chat, files or logs. Keep checkout disabled until the exact merchant, environment and approved public origin are verified. Confirm authenticated webhook and independent transaction verification check amount, currency, status and order reference; fulfill the vote order once. Establish manual exception handling and real chargeback/refund reconciliation before accepting money.
- Verify the isolated candidate, including attempts with duplicate, late, reversed or mismatched receipts. Do not charge real money during readiness testing. Publish the approved rules before opening a real competition.
