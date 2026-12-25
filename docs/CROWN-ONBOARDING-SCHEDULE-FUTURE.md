# Future Crown staged onboarding and voting flow

This change does not alter, extend, republish or replace the separately approved December 31 contest or its fixed NGN 100,000 prize. It creates an optional, independently reviewed future round workflow; no round, votes, opening date, voting date, or rules are seeded. No payments or prizes are authorized by this code.

- Apply crown-onboarding-schedule.sql only to the dedicated live Crown D1 after existing Crown live and direct schemas. Add to isolated migration inventory, not main member DB.
- Set CROWN_SCHEDULE_SCHEMA=ready and CROWN_SCHEDULE_ENABLED=approved only after isolated acceptance. Set CROWN_SCHEDULED_ROUND_ID to the exact future reviewed slug (never christmas-2026), and CROWN_SCHEDULED_RULES_SHA256 to the exact approved UTF-8 published rules. The existing Crown direct public, owner rules and funded prize flags still apply. In addition, set CROWN_SCHEDULED_OWNER_RULES=approved and CROWN_SCHEDULED_PRIZE_FUNDED=approved only after evidence specifically covering this future campaign; a legacy prize funding approval cannot cover another campaign. No Build Wave fallback for this future ID.
- In authenticated founder Crown management, select the actual future WAT onboarding opening and closing time. Publish the exact independently approved rules, including lines below; opening must be in the future, close must be later than opening +72 hours, and the new round cannot overlap an existing enabled contest. The transaction writes the round, pinned rules, and immutable onboarding schedule together. No guessed or retroactive opening date.
- Voting begins unannounced: voting_opens_ms is NULL until the founder explicitly selects it after actual onboarding has opened. Start must be at least 72 hours after onboarding opens, not in the past, and before close. Once selected it cannot be altered. Registration stays free and open through the closing moment even if voting is already open.
- To announce a voting start or take money requires CROWN_SCHEDULED_PAID_PROVIDER_APPROVAL=approved for the exact future paid vote campaign, as well as all existing direct Paystack Crown approval, collection, risk-operations and verified merchant gates. General Emorva approval is insufficient. No real provider call without these. If a gate is withdrawn, no new order or provider initialization occurs; existing callback drain remains independently verified against the immutable per-order vote-open and close window.
- Adult contestant must have a normal active Emorva member account, verified adulthood, female profile with valid age/name/location, linked Telegram account and explicit private album upload consent with at least one subsequent photo. No public matchmaking visibility or purchase is required. The Crown portrait is independently consented and reviewed; normal private media remains private. No new requirement applied to old contest entrants.
- Searchable ranked entries and candidate URLs continue unchanged. During onboarding, direct candidate pages invite visitors to view the contestant without payment controls. After verified successful capture only, receipt provides optional vote-again/another-contestant and discover links. No fake or pending result is shown as success.

The exact pinned future rules MUST include these lines (replace UTC ISO timestamps with actual founder-selected reviewed times):
Contestant onboarding opens: <opening-ISO-UTC>.
Entries and voting close: <closing-ISO-UTC> (exclusive).
Voting start will be announced separately after at least 72 hours of free onboarding. Registration remains open through closing.
Voting price: NGN 50.00 per vote; 2 to 1,000 whole votes per checkout.
Contest qualification: 1500 confirmed on-time votes.
Organizer-funded fixed prize: NGN 100000.00.

Owner must independently approve complete terms, funded prize evidence, actual date, final tie, cancellation/no-qualifier/refund and support policies, separate provider approval, required member media schema and operational safeguards. Do not publish or activate on the strength of this patch alone.

Branding: main title Emorva Crown; footer An Emorva initiative. Include the exact optional rules line `Prize partner: Global Web Stores.` only after confirmed GWS placements and benefits have been approved; then the header displays subtle secondary attribution. Do not claim unapproved benefits or change the active Christmas round.

Production binding limit: the seven non-secret Crown schedule settings may instead be stored in the validated `CROWN_SCHEDULE_CONFIG` JSON string; the exact keys are the individual CROWN_SCHEDULE* names described above. Explicit individual values override the bundle (including a disabling value). Unknown/non-string fields and malformed bundles fail closed; do not include keys or secrets. Leave the future paid-provider gate disabled until specific approval.
