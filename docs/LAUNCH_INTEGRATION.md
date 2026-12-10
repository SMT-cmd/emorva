# Emorva launch integration
Working release gate for the master checklist. The product is a mobile-first web app with Telegram as a companion. Cloudflare Pages is the web host, D1/R2 retain app state and approved private media, Supabase Auth handles email credentials, and Resend provides the branded sending domain. No secrets, personal data, or live credentials belong in this file.

Record source SHA, environment, smoke evidence, operator, timezone, and the decision for each gate. A synthetic pass does not complete provider, physical-device or commercial acceptance. Keep features off by default until their own gate passes.

| Gate / MAB IDs | Required proof before opening the gate |
| --- | --- |
| Signup and recovery, 09-02 to 09-06, 12-06, 15-03 | Confirm Supabase Auth uses branded SMTP and approved code templates; receive signup and reset emails on controlled authorized accounts; test account discovery abuse, session expiry and logout; confirm Telegram and website account linking, founder pairing and revocation, rejection for an ordinary member. |
| Discovery and media, 05-05, 08-05, 09-10, 12-10, 15-06, 15-09 | Use verified adults and fictional media in an isolated pilot; test private upload, progress, validation/quarantine, explicit moderator decision, chosen preview and audience, revocation and unauthorized media playback. |
| Reporting and blocking, 11-08, 15-08 to 15-12 | Verify reports from a real eligible interaction arrive in a staffed, role-restricted safety queue. Test audit, duplicate/request limits, reciprocal block behavior across search, introductions, notifications and contact access. Do not advertise reporting or enable the report flag without an operational review queue. |
| Connection fee and credits, 10-16, 16-01 to 16-12 | Website only, no meetups or bot charges. Verify agent approval, test funding, fixed fee, mutually accepted request, one-time debit, receipts, lost-response retry, refund, reconciliation and contact withdrawal. No real debit or settlement without appropriate approval and evidence. |
| Experience, 04, 08, 10, 13, 18, 19 | Re-run screenshots and state tests against the exact candidate. Verify Android Chrome, iPhone Safari and real Telegram link/install; test accessibility, reduced motion, offline, error, and session/invite expiry. |
| Operations, 14-05, 20-01 to 20-11 | Prove additive D1 schema application and restore in isolation. Confirm Pages build identity, both hostnames, webhook continuity, monitoring and rollback. Use an invite-only pilot before public signup. |

## Discovery data
Search receipts record only member references for new searches. Render fresh eligibility, consent and profile content each time. Older receipts are read as references only; design an approved retention and deletion run for previously stored snapshots separately. The report endpoint does not record arbitrary private message content or expose a target account's existence.

## Stop conditions
Missing trusted adult verification, an unstaffed moderation/report process, an untested signed owner session, untested reset delivery, or an unproven ledger keeps that relevant surface off. Never report full launch readiness simply because the domain loads. Keep the existing bot URL working unless its replacement is tested in Telegram.
