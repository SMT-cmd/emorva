# Staff operations and founder oversight
Ordinary member discovery, interest, mutual acceptance and website connection fees do not need the founder to approve them.

The founder grants or revokes staff access, not individual routine decisions. Trust & Safety staff review private media and member reports. Finance staff review wallet-credit exceptions inside the site; these do not replace actual settlement, external refund controls or audited provider checks. Access cannot be self-claimed. Reviewers must have a live website session and an independently vetted active member account. Identity, staff admission, staff authorization, and adult assurance are separate.

## Isolated activation order
1. Apply base schemas and the founder role schema. Add `database/staged/operations-roles.sql` before migrations containing staff-role predicates, including credit recovery and profile moderation. Complete audited staff provisioning separately; do not convert pending accounts to active without vetting.
2. Keep `OPERATIONS_ROLES_ENABLED` off until the role flow is tested. The founder opens Staff access and verifies the exact account reference before assigning the smallest necessary role. The prospective staff person can find their own reference at `/operations`. Do not share ordinary member lists or create a public employee directory.
3. If testing with authorized staff instead of the owner alone, use `TELEGRAM_STAFF_PILOT_ONLY=true` in the isolated hosted pilot and configure `TELEGRAM_STAFF_PILOT_IDS` as a private JSON list of verified Telegram numeric strings. Founder-only mode takes precedence. Invalid or missing lists fail closed for staff, and neither pilot admits arbitrary public email signup. Allowlisting alone is not role grant, and it never approves adult verification.
4. Test the assigned workspace at `/operations`, non-staff denial, founder grant audit, cross-role denial, and immediate revocation. Independently test both provider sign-in and a non-founder browser with authorized accounts. Only enable each queue after its own data, privacy and operations review. Do not enable real finance actions using synthetic evidence.

The QA branch does not change production DNS, bot settings, credentials, feature flags or migration state. Operational staffing, real provider login, private uploads, eligibility verification and end-to-end settlement remain separate acceptance gates.

Optional Telegram connection notices default off. Enabling the service still requires each verified member’s explicit opt-in. Turning it off removes queued notices; no match details or contact information go in bot messages.
