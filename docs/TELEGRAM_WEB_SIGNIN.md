# Telegram-first website sign-in
Open Emorva from its official Telegram bot. In the Mini App, generate a website link and enter the separately shown code within 90 seconds. The browser gets a 4-hour, revocable session for the same D1 member; the signed Telegram identity does not approve adult verification.

Release separately from payment or public discovery. Verify the additive telegram-web-session schema in a test D1 database before production. Enable TELEGRAM_WEB_SIGNIN_ENABLED only after the signed Mini App, outbound browser opening, one-time redemption and rollback are verified on live hosting. Never share or log the code, link or Telegram init data.

Leave FOUNDER_TELEGRAM_SIGNIN_ENABLED unset until a trusted founder provisioning ceremony associates the owner's signed Telegram identity with an active member and adds the audited founder role. Setting the account ID alone is not enough. Test a normal member cannot load the founder API. Telegram founder mode does not require the Google client. It does not enable credit issuance. A session has no authority to process a payment or mark a person as age-verified.
