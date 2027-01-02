# Crown replacement private notifications

Release-managed, additive migrations (never seed recipients or notify existing grants):

1. Apply `database/staged/crown-replacement-notices.sql` only to the live Crown D1, after `crown-declined-portrait-permits.sql`.
2. Apply `database/staged/member-crown-replacement-notices.sql` only to the member D1, after `review-clearance.sql`.
3. Update the existing `emorva-account-updates` Worker from `providers/account-updates/worker.mjs`. Preserve its existing CROWN and DB bindings, JOURNEY_KEY and SEND_KEY secrets, TIMER Durable Object class, and compatibility settings. No new worker, subscription, secrets, or cron is required.
4. Deploy the matching Pages release. Existing community-clock and account-updates timer process their durable queues. A new grant schedules immediate Telegram processing with waitUntil; email waits for the existing five-minute timer. Older grants are never automatically enqueued.

A Founder may choose **Notify contestant** for one existing open declined-portrait authorization that has no notice record. This action is idempotent and recipient-scoped, with no ability to specify another address or chat. The contestant must use their same account at https://emorva.afrinethub.com.ng/crown#replace-portrait. Only active open requests generate the in-app prompt or an external notification.

The latest explicit Telegram age-review notification consent and current linked private chat are required; a recorded Telegram stop prevents that channel. Otherwise the verified, encrypted review-result email may be used under the existing transactional review-email policy. Unavailable channels leave a durable in-app notice, not a false delivery claim. Existing setup-reminder opt-out rules are unchanged.

A transport claim is committed before sending; one accepted Telegram message or Resend request is final. Explicit Telegram 400/403 rejection allows a verified email fallback. Ambiguous responses or interrupted claims are marked for manual checking and never blindly retried. A provider acceptance receipt is not proof that the recipient saw the message. Approval continues the existing approval notification path only.
