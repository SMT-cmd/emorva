# Emorva Telegram bot token: secure handoff

**Deployment target:** Cloudflare Pages project `emorva`, production environment (not the independent Worker script).  
**Status:** Token has not yet been supplied; never commit a placeholder credential or the real token.

## One-time founder action

1. Create the bot at https://t.me/BotFather using `/newbot`.
2. Open https://dash.cloudflare.com/ and select the existing Cloudflare account containing the Pages project **emorva**.
3. Open **Workers & Pages → emorva → Settings → Variables and Secrets → Production → Add**.
4. Enter exactly **`TELEGRAM_BOT_TOKEN`** as the variable name.
5. Paste the token only into the Cloudflare **Value** field.
6. Choose **Encrypt / Secret** and save. Never create this as plaintext.
7. Return to the project conversation with only the public bot **@username** and the words **"Bot token saved in Cloudflare"**. Do not paste the token in chat, GitHub, email, screenshots, or issue comments.

The real token is encrypted and cannot be retrieved in plaintext from the Cloudflare dashboard or management API after it is saved. The running Pages Function can read `context.env.TELEGRAM_BOT_TOKEN` on the next deployment.

## Engineering follow-up

- Verify a `secret_text` binding named `TELEGRAM_BOT_TOKEN` exists without displaying its value.
- Provision an independent, random `TELEGRAM_WEBHOOK_SECRET` as another Cloudflare secret, and set Telegram's webhook `secret_token` to that value.
- Ensure `/api/telegram/webhook` verifies the `X-Telegram-Bot-Api-Secret-Token` header.
- Register the webhook only after the relevant code is deployed and the bot identity is verified with Telegram's `getMe` method.
- Configure the Main Mini App / menu button in BotFather using `https://emorva.pages.dev/app` after a healthy deployment.
- Do not enable paid introductions, sharing of contacts or discovery until their independent release gates have passed.
- If the token is accidentally disclosed, revoke it in BotFather immediately, replace the Cloudflare secret, and reset the webhook.

## Source of truth
https://developers.cloudflare.com/pages/functions/bindings/#secrets
