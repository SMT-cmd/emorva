# Emorva integrated website-paid flow — review only

The source is reconciled from the original connection handoff and the later privacy, wallet, availability, and agency work. No production toggles or database migrations are implied by this branch.

## Run the complete synthetic journey

Use Node 24, then:

    npm install --no-package-lock
    npm test
    npm run build:pages
    npm run lab:paid-flow

Open http://127.0.0.1:18273 on that computer. The loopback lab prepares two fictional adult profiles and an agent. It simulates Telegram linking and media moderation locally, searches Ogun State, sends one interest request, waits for mutual approval, calculates each member’s shortfall, funds both with test agent stock, waits for both to confirm their own fee (100% finder / 80% available member), settles both wallets once, and checks that contact permission can be withdrawn. No real Google sign-in, bot calls, R2 transfers, or money are made by the lab.

## Safe release boundaries

- The browse checkbox is only a notice. Verified adult status still protects matching and media.
- Telegram handles onboarding and opted-in notifications, not redirects for bot-started paid purchases. The standalone website's authenticated server session must identify the actor.
- Test base schema, 0002, handoff 0003, then staged link, agent, media/availability, wallet, website workflow and founder-auth schemas in dependency order. Compare with the production schema and take a backup; don't blindly replay ALTER TABLE statements.
- Founder sign-in requires a Google Identity Services Web OAuth client ID for https://emorva.pages.dev, verified-email allowlisting, an active canonical founder role, the sign-in schema, and FOUNDER_SIGNIN_ENABLED=true. The two allowed Gmail addresses map to one founder role. No real email addresses, client secrets or bootstrap credentials are in this branch. Rate-limit sign-in before activation.
- Real agent and member flows still need live standalone member sign-in, provider-backed eligibility, moderation, agent verification, reversals and refunds, audit, and financial reconciliation. Stock issuance stays off by default. Only the authorized website server may serve approved private preview assets.

## Adult category pricing for review

Friends with Benefits: ₦5,000. S/F Mates: ₦5,000. HK: ₦8,000. The label is Connection fee. There are no short-time or overnight sales. The catalog shows naira guide prices; live website credit pricing is a separate reviewed server setting and remains disabled.
