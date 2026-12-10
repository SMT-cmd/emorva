# Email/password rollout
Email auth is additive and disabled by default. Supabase Auth stores credentials; D1 stores only the provider UUID, Emorva account mapping, and hashes of browser sessions. No automatic merge by email or Telegram name. Email verification does not confer adult verification, founder status, or payment access. Founder-only pilot mode keeps email onboarding off.

Before enabling email sign-in, apply `database/staged/email-web-session.sql` to an isolated D1 database. The Supabase Auth operator configures the approved production site URL, branded SMTP sender, confirmation requirement and rate limits. Both confirmation and recovery templates must show the six-digit token. Verify delivery for each through controlled inboxes. Keep the SMTP credential server-side. If the operator requires CAPTCHA, it needs compatible client UI before activation.

Use EMORVA_AUTH_URL, EMORVA_AUTH_PUBLISHABLE_KEY, and EMAIL_SIGNIN_ENABLED only after provider configuration and live acceptance tests. Verify that passwords and Supabase session tokens never appear in logs, that email signup creates only an unverified member, and that a password reset revokes all app-issued email sessions. Do not use this as proof that public matching or checkout is ready.

## Link Telegram from the website

Apply `database/staged/telegram-account-link.sql` following the web-session schemas. Leave `TELEGRAM_ACCOUNT_LINK_ENABLED` unset until the authorized Telegram operator verifies an existing Main Mini App or named Mini App launch link for Emorva from both desktop and Android. Set `TELEGRAM_ACCOUNT_LINK_MINI_APP_URL` to that approved bare `https://t.me/EmorvaBot` URL or its registered Mini App path. The start parameter must reach the approved branded host at `/app` in signed Telegram init data. Keep the existing bot menu and entry route during testing.

From the existing website account, open **Profile → Account → Link Telegram**. Inside the Mini App, confirm the Telegram account, then return to the original browser tab. Check that the account number matches before approving. Requests expire after ten minutes. Starting a new one invalidates the previous one. A Telegram identity with an existing separate Emorva account cannot be linked automatically, and the configured founder Telegram account is excluded. Linking leaves the email account’s canonical member, wallet and assurance in place. It conveys no permissions and does not opt into updates.

The release operator must verify the signed claim on the authorized Telegram launch URL before enabling linking. The local fixture uses synthetic Supabase users, Telegram init data and D1 rows and does not exercise provider delivery or the real Telegram Mini App.
