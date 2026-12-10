# Telegram-first website sign-in
Open Emorva from its official Telegram bot. In the Mini App, generate a website link and enter the separately shown code within 90 seconds. The browser gets a 4-hour, revocable session for the same D1 member; the signed Telegram identity does not approve adult verification.

Open the destination in an external browser and enter the PIN shown in the Mini App. The one-time browser proof is carried in the link fragment. If the browser already has an Emorva session, sign out of that session before using a new link. Signing out revokes that browser’s email and Telegram website sessions.

Release separately from payment or public discovery. Verify the additive telegram-web-session schema in a test D1 database before production. Enable TELEGRAM_WEB_SIGNIN_ENABLED only after the signed Mini App, outbound browser opening, one-time redemption and rollback are verified on live hosting. Never share or log the code, link or Telegram init data.

Leave FOUNDER_TELEGRAM_SIGNIN_ENABLED unset until a trusted founder provisioning ceremony associates the owner's signed Telegram identity with an active member and adds the audited founder role. Setting the account ID alone is not enough. Test a normal member cannot load the founder API. Telegram founder mode does not require the Google client. It does not enable credit issuance. A session has no authority to process a payment or mark a person as age-verified.

Set TELEGRAM_FOUNDER_PILOT_ONLY=true for a founder-only first release. A missing founder ID closes both entry points rather than silently allowing signups; do not disable the gate until public onboarding is approved. Include the actual /founder browser route and /api/founder-workspace in hosted verification; the dashboard uses the agent application and credit ledger schema in addition to sign-in tables. Browser handoff routes directly to Founder only after server confirmation.
