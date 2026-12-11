# Local release acceptance

From a clean checkout on Node 24:

```sh
npm ci
npm ci --prefix providers/supabase-email
node scripts/release/local-acceptance.mjs
```

This runs the app suite and offline Postgres/email fixtures, builds the Pages client and compiles the Functions, starts the existing loopback connection lab, and exercises the age switch both ways. It then uses pre-verified fictional fixtures for discovery, request, acceptance, quote, test credits, payment replay, consent, and revocation. The synthetic account that only declares its age stays unverified. No external provider, payment, account, or production traffic is required.

For the full browser matrix, install Playwright and Chromium and add `--browser`. Set `PLAYWRIGHT_ENTRY` to the installed Playwright or playwright-core module entry if it is not available in this checkout. Set `CHROMIUM_PATH` and `CHROMIUM_EXECUTABLE` to the installed Chromium binary if your system differs. The suite points all browser scripts at a local Pages preview. Local ports 18273 and 4187 must be free. `--skip-build` reuses an existing local Pages build after an otherwise identical run.

This acceptance suite is not a public launch check. Real-device sign-in, email delivery, age checks, scanner configuration, data retention and operator approval stay separate. Record blockers in the release review rather than marking a simulated flow as commercially live. Before enabling any feature, confirm the intended environment settings and database migration order, the privacy contact and retention policy, and the exact rollback revision.
