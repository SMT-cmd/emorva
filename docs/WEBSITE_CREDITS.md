# Website credits and checkout

Apply `database/staged/website-topups.sql` after the existing staged schemas and any member-media safety migration. It adds the top-up request and fulfilment records. Previously issued stock, member referrals, credits, spend and reversal records stay in place.

- `/app/credits` uses the signed website session. Unassigned members choose an approved, active agent or open an agent’s shareable referral link. The link survives email sign-in and only attaches the verified agent after the member confirms. It never signs up an ineligible account or moves credits. Approved agents can copy their link next to their stock and assigned requests.
- A member can request or cancel an open top-up. An approved agent can fulfil only requests assigned to them. The agent records a checked reference. A database trigger allocates units across that agent’s older available lots and produces a stable receipt in the same statement. The existing canonical website-wallet ledger incorporates every allocation. An interrupted write can be retried with the same reference without allocating twice.
- The founder reviews applications, can open a founder agent profile and can record stock issuance with an auditable receipt. Retrying issuance with the same receipt and the same details returns that receipt. Finance requires a separately assigned role for charge exceptions and reviewed credit reversals.
- The sender can review the fee on an unexpired, mutually accepted website connection. Confirming spends the displayed credit units. A dropped response rechecks the payer-only receipt before a retry. Charge status leaves each participant’s contact permissions under their control.
- Telegram remains for onboarding and opted-in updates. The paid routes require website cookies and reject Telegram Mini App authorization. No payment provider instructions, off-platform payment links or cash movement are included.

## Review controls

Keep `WEBSITE_AGENT_WORKSPACE_ENABLED`, `WEBSITE_AGENT_CREDIT_MUTATIONS_ENABLED` and `WEBSITE_CHECKOUT_ENABLED` closed outside authorized testing. Checkout also requires `WEBSITE_CREDIT_RECEIPTS_ENABLED` and `MEMBER_BLOCKING_GUARDS_REQUIRED`. Configure approved per-intent integer credit amounts as a server-side `WEBSITE_CONNECTION_PRICES` JSON object, independently of public guide prices. Apply the durable blocking migration and verify its guards before opening checkout. Opening the website credits read/application workspace alone does not permit stock issuance or top-up fulfilment.

`node --test tests/website-credit-routes.test.js` covers application and selection, referral privacy, existing-schema upgrade, cancellation, insufficient and split lot stock, concurrent fulfilment, competing checkout requests, insufficient credits, quote expiry, payer confirmation, receipt recovery and contact permissions using synthetic accounts and disposable SQLite.

Before enabling any live funding, the Emorva finance owner must approve the funding and support-case evidence workflow, pricing, the dispute/reversal policy and reconciliation. The Cloudflare operator must verify isolated D1 migration and backup, role review and the complete hosted pilot. These tests provide synthetic evidence only.

### Founder and agent links

- The **Share links** section of the Founder workspace separates the founder’s member referral from the agent application. The member referral is tied to the founder’s verified agent record and requires the member’s explicit confirmation.
- The agent application uses `/agents/apply`. The link alone gives no special role and does not bypass invite-only account creation. Existing eligible accounts can apply after signing in. The founder reviews pending applications, and approval gives the agent access to their own stock, requests, and referral link.
- **Allocate credits** remains visible even when live credit mutations are off. The disabled form shows what will be required. Enable monetary operations only after the existing funding and reconciliation controls are verified.

`WEBSITE_FOUNDER_STOCK_ENABLED=true` opens only the founder’s stock issuance control. It keeps member top-up requests, agent fulfilment, checkout, and public signup controlled by their existing independent settings. Recording stock never moves cash; each allocation requires a receipt reference, checks the active agent, and is recorded once.

### Two-member checkout
Apply `database/staged/website-two-payer-checkout.sql` after member blocking and website credit recovery, before deploying code that reads its receipt views. Leave `WEBSITE_TWO_PAYER_CHECKOUT_ENABLED` off until checkout approval. The flag marks new website introductions for this model; existing introductions and receipts are never converted. Both members must be active and age-verified, mutually interested and separately confirm their own finite quote on the website. The finder pays the entire configured credit price and the available member pays 80% (two distinct charges, not an allocation). Configure two-member prices divisible by five to preserve exact whole credit amounts. The first confirmation does not hold or debit credits. When the second confirmation arrives, both current balances, participant eligibility, consent, and pending status are checked by the atomic settlement. A shortfall, expiry, cancellation or block never produces a partial debit. A Finance decision on either receipt reverses both charges in one case, restores only the original wallet credits and closes contact access. Turning off the new checkout flag does not delete old receipts or disable Finance recovery.

### Member onboarding links

The agent’s member onboarding link opens account creation, with email or Telegram signup available on the production website. A new member is linked to the active agent that shared it in the same database operation that creates the member account. There is no separate acceptance screen. Already-created members do not inherit an agent or change their existing association when they open a new link. Members who join without an agent can still choose one from the verified directory.

Approved agents copy a short, stable `/a/<code>` link. The link resolves only while the agent is active. Existing shared links under `/app/credits?ref=…` still work. They send signed-out people to account creation; already-signed-in people stay in their current wallet. The agent's public code is routing information only and cannot authenticate a member or change age, payment, or access permissions.

Approved agents can add WhatsApp and Telegram details in their credit workspace. Only their assigned members see these contact links. Opening a contact link does not share the member's wallet balance or fund an account.

### Founder stock

In the Founder Dashboard, use **Allocate credits** to find an approved agent by name and enter the credits sold. The standard rate is ₦15,000 for 30,000 credits. The action records that payment was received separately; it does not collect cash. The generated receipt makes a repeated submission safe. The older recorded-sale interface remains supported for existing integrations.

An approved founder acting as an agent does not have to top up their own stock. When they record and fulfil a request from an assigned member, the ledger issues only any shortage and consumes it in the same transaction. Ordinary agents remain limited to their available stock. This does not grant a founder unlimited personal spending credits or let them charge a member without confirmation.
