# Emorva developer handoff: age flow

Production and Preview run the same code with separate Cloudflare Pages environment settings. The provider is optional for the app shell, sign-in, profile setup, and self-declaration. It is not optional for independent verification.

| AGE_ASSURANCE_ENABLED | Provider binding | Result |
| --- | --- | --- |
| false | any | Both age forms are off. The rest of the app continues. |
| true or unset | absent | The signed-in profile offers the age declaration only. |
| true or unset | present with valid HTTPS origin | The profile can start a trusted provider check. |
| invalid value, or binding with invalid origin | any | The affected check reports unavailable; verification never grants access. |

The declaration stores a confirmation, not the stated age. It does not set verified status or unlock adult introductions, media, or checkout. Those remain subject to their existing checks. Keep those controls separate from availability of the rest of the app.

Run `npm ci`, `npm test`, and `npm run build:pages` with Node 22. See [deployment notes](DEPLOY_TELEGRAM_PAGES.md) and [release notes](RELEASE_CONTINUATION.md). Apply the tracked D1 migrations in order to an isolated environment first. Keep real secrets in Cloudflare, never in this handoff. Do not connect Production to a sandbox account. ProofAge production must still demonstrate an authenticated 18+ pass with supported Nigerian evidence before activating live verification.

## Try both modes and the complete connection

In this same repository, run `npm ci` and `npm run lab:paid-flow` with Node 24. Open <http://127.0.0.1:18273> on the same computer. Choose `true` or `false` and start a fresh run. The lab signs up a fictional account and exercises the actual age API: `true` without a provider records a declaration and leaves the account unverified; `false` turns the age forms off and the declaration is not accepted.

Click **Next step** to see the real connection service run on two pre-verified fictional adult fixtures, separate from the account that made a declaration. The lab shows discovery, interest, acceptance, test credits, two individually confirmed test charges (100% finder / 80% available member), contact consent, and withdrawal. Everything is discarded when the lab stops. No Cloudflare or production data, provider keys, Telegram calls, or real money are needed. For the configured-provider path, `node --test tests/age-assurance.test.js` exercises verified and rejected responses against an in-memory test provider.
