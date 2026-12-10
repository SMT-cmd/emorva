# Emorva mobile review
Start the experience on the website. Telegram is a companion for supported account journeys and notifications, not a prerequisite for browsing or for installing Emorva. Preserve the existing verification and payment controls. The UI is not authority to approve age, disclose contact details, or spend money.

## Screens and acceptance
- Public home and discovery: clear entry point to the app, no blocking install prompt.
- Member app: compact Profile / Discover / Requests controls; pending member can edit permitted profile details but may not search. Role and session decisions stay with the server.
- Email: phone-friendly signup, verification and recovery; live delivery is a separate provider release gate.
- Founder: role-gated workspace; narrow screens keep the status and main controls visible. Test long agent names and no-credit state.
- PWA: static reconnect fallback only; private data and API responses are never service-worker cached.

## Synthetic browser run
Build with `npm run build:pages`. Serve the built Pages app at loopback 127.0.0.1:4187, e.g. `npx vite preview --config vite.pages.config.ts --host 127.0.0.1 --port 4187`. Install playwright-core in a test tooling directory, then run `PLAYWRIGHT_ENTRY=/absolute/path/to/playwright-core/index.mjs node scripts/mobile-qa/check.mjs`. Set CHROMIUM_PATH if Chromium isn’t at /usr/bin/chromium, and optionally EMORVA_SCREENSHOTS to a scratch directory.

The check exercises 320, 375, 390, 768, 1024 and 1440 CSS px, with synthetic member and founder API responses. These checks are not evidence of live account creation, Android/iPhone native installation, Telegram authentication, private media moderation, or live settlement. Verify those separately before a public release.

## Design and verification references
- Master Application Builder, pinned at 320554fb: MAB-04-01, MAB-04-03, MAB-04-07, MAB-04-12, MAB-06-01, MAB-10-10, MAB-13-05, MAB-13-11, MAB-19-09. Use the role/state inventory and record native-device testing separately.
- Global Web Stores, pinned at 873b2df: UI UX Pro Max, Web Interface Guidelines, its design standard, and Superpowers verification-before-completion. Apply the transferable touch, focus, density and evidence rules; do not copy the marketplace brand or its business rules.
- No private profile, media, account, wallet or payment response is an offline capability.
