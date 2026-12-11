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
