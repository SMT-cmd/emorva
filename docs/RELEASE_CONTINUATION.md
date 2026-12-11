# Emorva release continuation

The continuation starts at `90e16ab9fa7686aa68b46266e9ff90345adbe576` on `work/emorva-member-safety`. All the related remote branches were ancestors of that commit except `work/emorva-agency-demo`, which contains an isolated agency demo. This review uses the real dashboard and APIs. The source under review is the GitHub PR head.

## Candidate scope

- The website signs in with a verified Supabase email account or a one-use Telegram handoff. Explicit Telegram account linking requires the email session and a claim from fresh signed Telegram data. Existing different member accounts require operator resolution. Founder access can use an independently confirmed Supabase subject with an audited Emorva role grant, or the Telegram pairing ceremony.
- Active, adult-assured members use the same availability and discovery records on both channels. Website introductions go to the recipient. Either participant can withdraw before the confirmed website charge. Reciprocal blocks stop discovery, invitations, contact and media access, while preserving payer receipts and reconciliation records.
- Private media is screened, stored in quarantine and approved by a delegated reviewer before it can be shared individually. A participant can withdraw their current phone permission independently of the fee. The website reveals a number only when both current permissions and the completed, unreversed charge are valid.
- The standalone credits workspace covers approved agents, referral or agent selection, top-up requests and fulfilment from assigned stock. The founder oversees applications and stock issuance. Finance reviews reversals and reconciliation. The connection payer confirms a disclosed quote and can recover the receipt after an interrupted response. Telegram keeps the opt-in companion flow.

## Database and local checks

Run `npm test`, `npm run build:pages` and `npx wrangler pages functions build functions --outfile <scratch>/functions.mjs`. The ordered file list lives in [the Pages migration test](../tests/pages-migrations.test.js). It applies 21 schema files to a disposable SQLite database and verifies an upgrade with existing membership, credit and media rows. Apply only the pending suffix to an isolated copy of the target database and preserve the migration journal. Install reciprocal block guards before allowing blocks, and keep them active once blocks exist. Do not turn off connection classification after creating tagged website requests.

The three [browser scripts](../scripts/mobile-qa) run against a local production Pages build using synthetic browser responses. They cover widths from 320 to 1440 CSS pixels, keyboard navigation, focus, tap targets, state failures, reconnect, reduced motion, install instructions and offline cache policy. The Android Telegram fixture checks the app's SDK call and external-browser handoff contract. Provider delivery, physical installation, and true Android Chrome/WebView behavior require the hosted pilot.

Baseline rechecked at the saved commit. 76 tests passed, the Pages and Functions builds succeeded, the original browser scripts passed all six widths, and the 18 baseline SQL files applied successfully on fresh and populated disposable SQLite. The PR records the final candidate's results separately.

## Hosted pilot dependencies

The existing Cloudflare Pages project is `emorva` and its production branch is `main`. On 2026-12-10 both configured hostnames returned HTTP 200. Cloudflare reported production source `d0aca622dd52163ef24e258aac7ea7b37273238a`. Automatic previews were disabled, and the Preview and Production D1 bindings pointed to the same database. No candidate or synthetic write was sent to that environment.

| Gate | Prerequisite and owner |
| --- | --- |
| Hosted candidate | The Cloudflare project operator must bind an isolated Preview D1 and private R2, scope pilot variables and verify build identity. Continue using the existing Pages project and approved branded host. Keep the current bot and Mini App entry until the replacement is verified inside Telegram and Android Chrome. |
| Founder access | The proprietor and operator must independently confirm the owner, provision the immutable Supabase subject and Emorva role or complete the Telegram pairing ceremony, and verify the founder and a denied member. See [Supabase owner access](EMAIL_SIGNIN.md) and [Telegram founder pairing](TELEGRAM_FOUNDER_PAIRING.md). |
| Signup, link and recovery | The Auth operator must configure Supabase with approved code templates and branded SMTP, verify delivery to controlled accounts, and confirm BotFather's named Mini App launch URL and account-link claims. Leave `TELEGRAM_PUBLIC_SIGNUP_ENABLED` unset during the invite-only pilot. |
| Adult matching | The platform operator must supply a private attested age-assurance service, verify the provider workflow with controlled adult and rejected fixtures, and prove the signed result and revocation processes. Keep discovery and adult introductions closed. |
| Private media and reporting | The Cloudflare operator and Trust and Safety lead must validate the private scan binding, establish reviewer coverage and retention, and test revocation and abuse reports in the isolated pilot. See [standalone member safety](STANDALONE_MEMBER_SAFETY.md). |
| Credits and real funding | The finance owner must approve integer fee schedules, funding and attestation procedures, disputes and audit reconciliation. The operator must rehearse backup and migration, then run a verified standalone pilot with test credits. Keep live funding and spending closed. See [website credits](WEBSITE_CREDITS.md). |

## Adult assurance service contract

The website API at `/api/age-assurance` is default-off. Enable `AGE_ASSURANCE_ENABLED` only with the approved private `AGE_ASSURANCE_PROVIDER` service binding and exact HTTPS `AGE_ASSURANCE_PROVIDER_ORIGIN`. Emorva sends only the opaque attempt ID, expiry and requested minimum age to the private adapter. The adapter must implement idempotent `POST https://age-assurance.internal/begin` returning the same attempt ID and approved browser URL. `POST https://age-assurance.internal/check` returns the matching ID and a decision of `pending`, `failed` or `passed`. A passing decision must explicitly include `ageAtLeast18: true` from an authenticated provider result. The adapter owns provider signature verification and authoritative age calculation. It must never accept a client-supplied birthdate or verdict as proof. Keep provider IDs, identifying documents and credentials outside the Emorva attempt store. The test fixture exercises the API contract without an external provider.
