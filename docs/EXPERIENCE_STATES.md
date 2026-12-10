# Emorva screen states and motion
Applies the Master Application Builder experience playbook and quality gate. Loading does not look like signed-out; a failed lookup does not look like an empty result. Keep feedback local to the screen, keyboard-readable and specific about what the person can do next.

| Journey | Implemented in this slice | Still requires separate evidence |
| --- | --- | --- |
| Member entry | Loading, service failure/retry, signed-out, expired session, unavailable account, offline/fetch timeout | Live Telegram and email grace/expiry on phones |
| Profile and Requests | Locked without verification, saving and disabled controls, saved confirmation, request-list loading/retry/empty | Live provider verification, declined and revoked payment states |
| Discover | Pending lookup, zero results, error/uncertain response, no automatic resubmission, offline guard | Live search and credit reconciliation |
| Email | Loading, intentionally closed, connection failure/retry, offline guard, reset and success feedback | Live SMTP and account linking |
| Founder | Initial load, failed load/retry, empty applications, disabled offline writes | Verified owner sign-in, denied non-owner, live stock workflow |
| Shared | Generic offline page, no private caching; one 160 ms reveal for switched member panels; no motion with Reduce Motion | Native device install and motion verification |
| Media and paid connection | Not activated or claimed complete in this slice | Upload progress, retry/quarantine, contact-consent, funding, debit, refund and settlement acceptance |

Animation is only in the incoming panel; no blocking splash, loop, auto scroll, or layout shift. A partial-response state from a mutation must never claim success without server confirmation. Only safe account checks receive a one-click retry.

Run the built Pages app locally on loopback as described in MOBILE_WEB.md, then run `PLAYWRIGHT_ENTRY=/path/to/playwright-core/index.mjs node scripts/mobile-qa/experience.mjs`. Test SaaS providers separately.
