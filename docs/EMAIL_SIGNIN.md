# Email/password rollout
Email auth is additive and disabled by default. Supabase Auth stores credentials; D1 stores only the provider UUID, Emorva account mapping, and hashes of browser sessions. No automatic merge by email or Telegram name. Email verification does not confer adult verification, founder status, or payment access. Founder-only pilot mode keeps email onboarding off.

Before enabling email sign-in, apply `database/staged/email-web-session.sql` to an isolated D1 database. The Supabase Auth operator configures the approved production site URL, branded SMTP sender, confirmation requirement and rate limits. Both confirmation and recovery templates must show the six-digit token. Verify delivery for each through controlled inboxes. Keep the SMTP credential server-side. If the operator requires CAPTCHA, it needs compatible client UI before activation.

Use EMORVA_AUTH_URL, EMORVA_AUTH_PUBLISHABLE_KEY, and EMAIL_SIGNIN_ENABLED only after provider configuration and live acceptance tests. Verify that passwords and Supabase session tokens never appear in logs, that email signup creates only an unverified member, and that a password reset revokes all app-issued email sessions. Do not use this as proof that public matching or checkout is ready.

Email sign-in is independent of enrollment. For an invite-only run, set `EMAIL_PILOT_EMAILS` to a JSON array of approved addresses in the isolated environment and keep `EMAIL_PUBLIC_SIGNUP_ENABLED` unset. The API rejects other addresses before contacting Supabase. Apply the same restriction at the provider with a [Before User Created hook](https://supabase.com/docs/guides/auth/auth-hooks/before-user-created-hook) for a dedicated pilot project. Outside a pilot, existing enrolled members can sign in with public signup closed. A new Emorva identity requires an approved pilot address or the explicit public signup flag.

## Founder access through Supabase

The owner can sign in at `/founder` without a Telegram account or a Google OAuth client. Use a controlled, confirmed Supabase email account. Independently verify the owner and obtain that account’s immutable Supabase user UUID from the authorized Auth operator. Confirm sign-in creates the expected `email_member_identities` row on the intended Emorva database, then grant the recorded member `staged_founder_roles` through the audited operator process. Record the approval in `admin_audit`. Keep public signup closed.

Set `FOUNDER_SUPABASE_SIGNIN_ENABLED=true` and `FOUNDER_SUPABASE_SUBJECT` to the verified UUID in the intended environment. The server checks both the website cookie from Supabase sign-in and the current Emorva founder role. An email address cannot grant the role. Verify the browser reaches `/founder` and that a different confirmed account is denied both the workspace and staff-role administration. Test sign-out and role revocation. Founder sign-in leaves adult assurance and financial controls gated. Telegram founder mode takes precedence when configured. Disable the Supabase founder flag or remove its configured subject to close this entry point.

## Link Telegram from the website

Apply `database/staged/telegram-account-link.sql` following the web-session schemas. Leave `TELEGRAM_ACCOUNT_LINK_ENABLED` unset until the authorized Telegram operator verifies an existing Main Mini App or named Mini App launch link for Emorva from both desktop and Android. Set `TELEGRAM_ACCOUNT_LINK_MINI_APP_URL` to that approved bare `https://t.me/EmorvaBot` URL or its registered Mini App path. The start parameter must reach the approved branded host at `/app` in signed Telegram init data. Keep the existing bot menu and entry route during testing.

If no Main or named Mini App is configured, pilot the private bot fallback instead. Apply `database/staged/telegram-account-link-reservation.sql` after the link schema. With `TELEGRAM_ACCOUNT_LINK_MINI_APP_URL` unset, `TELEGRAM_ACCOUNT_LINK_BOT_FALLBACK_ENABLED=true` selects the existing verified Emorva bot and its private Web App button when account linking is explicitly enabled. The configured branded host may be either `https://emorva.afrinethub.com.ng` or `https://emorva.pages.dev`; other origins are rejected. The bot accepts the one-time deep-link proof only from its authenticated private Telegram sender. Its reply never contains the proof, email address or member identifier. The sender still explicitly confirms with signed Telegram Mini App data, then approves in the original email browser. There is no BotFather setting change for this path; pilot-check an authorized account on desktop and Android before public launch.

From the existing website account, open **Profile → Account → Link Telegram**. Inside the Mini App, confirm the Telegram account, then return to the original browser tab. Check that the account number matches before approving. Requests expire after ten minutes. Starting a new one invalidates the previous one. A Telegram identity with an existing separate Emorva account cannot be linked automatically, and the configured founder Telegram account is excluded. Linking leaves the email account’s canonical member, wallet and assurance in place. It conveys no permissions and does not opt into updates.

The release operator must verify the selected transport with a controlled signed claim before enabling public linking. The local fixture uses synthetic Supabase users, Telegram init data and D1 rows and does not exercise provider delivery or the real Telegram Mini App.

## Age declaration

Apply `database/staged/member-age-declaration.sql` after the member schema. A signed-in member can record their own declaration using a whole-number age of 18–99 and an explicit 18+ checkbox. Emorva stores only the boolean and timestamp, not the entered age or any identity document. Repeating the request is safe. This does not alter the member’s account status or approved provider result and does not unlock matching, private media, or payment. The public catalog’s browsing declaration is separate and stays on the device.

## Branded code templates

Use [Confirm signup](../providers/supabase-email/confirm-signup.html) (subject: “Confirm your Emorva email”) and [Reset password](../providers/supabase-email/reset-password.html) (subject: “Reset your Emorva password”) in the Emorva Auth project. Both intentionally use the six-digit Supabase token. Configure the sender on the verified Emorva email domain through custom SMTP. Keep the SMTP password in the provider dashboard, not Git. Installing a template alone does not prove delivery.

## Keep new signup controlled before switching on custom SMTP

The project already has branded code templates. While custom SMTP is off, Supabase limits its built-in email sender to project team addresses. Custom SMTP changes that. If a limited pilot is still intended, first provision the lowercased, time-limited tester addresses in `emorva_auth_private.pilot_signup_emails` and attach `public.emorva_before_user_created` in Supabase Auth Hooks. The [pilot migration](../providers/supabase-email/pilot-signup-guard.sql) creates a non-public allowlist and grants read/execute only to the Auth role; applying it does not activate the hook. Keep the app pilot allowlist aligned for the same rollout. The hook rejects new accounts not explicitly listed and leaves existing login/recovery alone.

Once live checks are authorized, test one allowlisted signup and one unlisted rejection through the Supabase provider and the website before connecting the verified Resend sender. Keep templates, URL settings and unrelated auth flags unchanged. Never store the SMTP password or the pilot email list in Git. [Supabase Auth Hooks](https://supabase.com/docs/guides/auth/auth-hooks/before-user-created-hook).

## Run the email and signup-guard checks without sending mail

From the repository root, using Node 22.16 or newer:

```sh
npm ci --prefix providers/supabase-email --ignore-scripts
npm test --prefix providers/supabase-email
```

The first command installs only the pinned test dependency. The tests need no credentials, running services, or internet access after installation. The PostgreSQL fixture checks migration replay and permissions. The integration fixture uses the actual signup guard, web API routes and branded templates with a synthetic Auth implementation and an in-memory outbox. It verifies that an unlisted or expired email cannot sign up directly at the provider, that an invited email can confirm its account and reset its password, and that a reset revokes existing web sessions. It does not prove live SMTP delivery, and does not activate the pilot hook or open signup.
