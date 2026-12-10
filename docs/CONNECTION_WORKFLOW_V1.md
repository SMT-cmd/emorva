# Emorva connection workflow — development branch
Status: implementation in progress. **Not deployed.**
Branch: `feature/connection-workflow-v1`.

## User flow implemented in this branch
1. Signed Telegram Mini App user signs in through the existing authenticated member API.
2. Existing profile includes display name, age, city, location area, interests and visibility. Additional gender and state fields are saved through `/api/demographics`.
3. Email and an optional +international-format phone are stored encrypted (AES-256-GCM) through `/api/private-profile`, never in public discovery responses.
4. Photos and videos can be uploaded through `/api/profile-media` once private R2 binding `PROFILE_MEDIA` exists; all uploads begin hidden and pending moderation.
5. A member who has an eligible active profile can enable 24-hour availability through `/api/availability`. No availability fee or reserve is charged in this version.
6. Discovery returns only members with matching active availability in the selected intent.
7. An interested member requests an introduction. The invited member is notified through Telegram when the bot has been configured and the recipient has initiated a chat.
8. The invited member can accept or decline; the requester can cancel. Acceptance moves the introduction to `pending_payment`.
9. Each member can separately authorize and withdraw phone release for a pending introduction.
10. Wallet endpoint shows recorded balances and history; **paid funding, payment settlement and contact exchange remain disabled**.

## New API routes
- `GET/POST /api/demographics`
- `GET/POST /api/private-profile`
- `GET/POST/DELETE /api/availability`
- `POST /api/intro-decision`
- `POST /api/contact-consent`
- `GET /api/wallet`
- `GET/POST /api/profile-media`

## New UI
`/app/desk` provides registration extras, active availability, incoming requests, wallet and private-contact management. The existing `/app` screen links to it.

## Data migration
`database/0003_connection_workflow.sql` is additive to the published database's `schema.sql` and `0002_member_features.sql`. **Do not apply it directly to production without a backup and schema review.** A separate unreleased local Emorva v0.3.0 patch reportedly contains other migrations numbered 0003 and 0004; reconcile those before deploying either set. Avoid overwriting another engineer's pending work.

## Required secrets and bindings
- `DB`: D1 already used by Emorva.
- `TELEGRAM_BOT_TOKEN`: BotFather token, not yet created.
- `TELEGRAM_WEBHOOK_SECRET`: webhook secret.
- `MINI_APP_URL`: optional full HTTPS URL for the bot web-app launcher, default `https://emorva.pages.dev/app`.
- `CONTACT_ENCRYPTION_KEY`: base64 encoding of 32 cryptographically random bytes, confidential and backed up securely. Loss of this key prevents private contact decryption. Key rotation requires a separate migration.
- `PROFILE_MEDIA`: private R2 bucket binding; never expose files directly to public HTTP without authorization and approved moderation.

## Security and business gates
- Existing adult-assurance gate remains active. No unverified profile publication or matching is unlocked.
- Existing profile visibility and intent opt-ins still apply.
- Do not enable paid matchmaking or phone release until: provider-verified funding, locked pricing per funding channel, atomic bilateral settlement, refund and dispute handling, concurrent acceptance tests, member permission checks, financial audits, and legal/payment review.
- Do not claim profile media is published; a separate moderated, authenticated delivery endpoint is required.
- Telegram-native livestreams cannot be created by a bot token. Live video and gifting are separate future workstreams; do not claim enabled.
- The bot must not assume it can send unsolicited messages to Telegram users who have not started its chat.

## Testing and release readiness
Run `npm install`, `npm test`, `npm run build:pages` and a local Pages Functions compilation. Test the new APIs with a real signed Telegram test session and fresh local D1 database. Confirm availability request races, expiration, account suspensions, opt-outs, and duplicate requests. Run format and magic-byte media checks; configure R2 in a nonproduction environment. **No successful CI/build verification has been claimed for this development branch.**
