# Emorva flagship redesign: implementation review

The supplied HTML and screenshots are visual references, not a replacement for Emorva's React application. This implementation uses the shipped Emorva mark, actual workflows and existing role checks. It does not import the prototype's sample balances, metrics, profiles, receipts, role picker or simulated approvals.

## What changed

- **Founder:** Today surfaces a single next action; the mobile dock and desktop rail separate Today, Fund, Allocate and Team. Fund members opens assigned top-ups without using the founder's personal spending balance. Allocating to approved agents, sharing links, stock history and assigning staff remain separate actions. Dashboard counts are still scoped to the agents displayed.
- **Agents and credits:** Approved agents land on member top-ups, available stock and onboarding tools before personal spending. Regular members keep their wallet entry, and an explicit checkout continuation still opens the wallet first. Empty and unavailable queues are distinguished.
- **Member:** A four-step first-profile setup collects name, declared age, location and visibility; verified age remains an independent provider decision. The next eligible step is visible, Discover shows one actual result at a time, and request states use plain language. Searching still follows the existing credit rules; reporting, blocking, age checks, contact consent and the receipt flow remain in place.
- **Sign-in:** Email and Telegram use the real brand with progress labels for the steps that exist. Expired-code recovery offers a fresh attempt; neither auth provider nor the signed Telegram handoff was replaced.
- **Operations:** Staff only sees queues for roles they hold. Finance presents website-credit restores separately from cash and disables changes while offline. The founder still grants access, rather than handling staff queues on Founder Home.
- **Recovery:** Shared loading, empty, offline and error states have distinct cues and bounded, reduce-motion-aware effects. The offline page remains generic and does not cache account content. Unknown pages keep the branded screen and return HTTP 404. No forced splash or extra network service was added.

## Evidence and limits

Run `node scripts/release/local-acceptance.mjs --browser` with Chromium to exercise the Pages and Functions builds, synthetic connection flows and browser suite. Browser fixtures use fictional accounts; they do not prove live account linkage, a production age decision, or a real credit transaction.

This release changes no provider, pricing, balance, role or checkout configuration. Known pages, onboarding links and APIs keep their existing routing behavior. Physical-device Telegram/iOS and real-provider acceptance remain separate from synthetic browser checks.

## App-first mobile follow-up

- Signed-out entry keeps the real mark and centers the sign-in card in the usable viewport. A safe-area navigation dock provides public Home, Safety, Privacy and Terms. Authenticated role navigation and protected actions never appear for a signed-out user.
- Email sign-in validates the address before opening the password step; only the password step makes a real sign-in request. Telegram retains its one-time signed handoff.
- The runtime startup display uses the real logo and finite animation; it stops when the app is ready and is static in reduced-motion mode. No timing gate was added to authentication.
- Founder uses focused Today, Fund, Allocate and Team destinations. Team includes separate links, applications, stock history and staff pages, with bounded lists. Member profile sections, request navigation and Agent/Operations queues are separate views rather than one long page. Existing deep links and role checks are preserved.
