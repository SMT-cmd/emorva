# Emorva connection flow: original model and current implementation target

This interpretation preserves the [original availability-based model](CONNECTION_WORKFLOW_V1.md) and reflects the owner’s later Telegram-first media and checkout decisions. It is not a claim that these features are live.

| Step | Implementation target |
| --- | --- |
| Signup | Sign up on the website or in Telegram. Website users confirm a one-time Telegram link. Make sure they have started the bot so it can send private updates. |
| Photos and videos | Members send ordinary profile media to the bot and explicitly choose what may be shared. Keep the media on Telegram and retain only the needed references. Do not require website upload scanning for this route. |
| Available | Available opts a member into search for 24 hours. Pause hides them, even if an old reservation exists. Turning availability off does not prevent a member from searching. |
| Search | Website results use location and preferences. Show only a basic profile and, if authorized and technically supported, one chosen preview photo rather than the full album. |
| Interest | Send the requesting member’s shareable media privately to the eligible recipient through the bot. Nothing goes to a group. No payment or contact release occurs. |
| Mutual interest | After the recipient accepts, send their permitted media to the finder. Both then decide on the website whether to confirm the connection. |
| Checkout | Finder is quoted 100% of the category fee; the available recipient is quoted 80%. These are two independently confirmed charges, not shares of one payment. No charge when either person declines, the quote expires or either balance cannot cover it. |
| Contact | Sharing phone or other private details still needs permission from both people, independent of checkout. Pause hides the profile from new or replayed search results. Blocks and consent withdrawal also stop pending media delivery. |

The free monthly allowance is 100 **search** credits, 5 for a search that returns matches, up to 5 profiles per search. It does not fund the paid connection wallet; a separate checkout-credit promotion has not been assumed. The historical proposed availability discount is not the new 80% recipient charge. Existing receipts must not be changed.

The [owner handover](OWNER_HANDOVER.md) governs live activation. Adult matching still requires independent 18+ eligibility. Checkout and Telegram notifications must be tested as separate, authenticated operations, not a bot invoice.

### Release configuration

- Apply the migration order in [the Pages migration tests](../tests/pages-migrations.test.js), including `telegram-profile-album.sql` and `website-two-payer-checkout.sql`.
- The bot will accept up to five photos and five videos from a linked, eligible member in its private chat. `/album` explains the controls. `/sharealbum` opts current uploads into future authorized exchanges, `/privatealbum` stops future delivery, and `/clearalbum` removes the stored references. These controls do not recall a message already delivered by Telegram.
- `FREE_AVAILABILITY_ENABLED`, `WEBSITE_CONNECTIONS_ENABLED`, `TELEGRAM_MEMBER_NOTIFICATIONS_ENABLED`, `TELEGRAM_PROFILE_ALBUM_ENABLED`, `WEBSITE_CHECKOUT_ENABLED`, and `WEBSITE_TWO_PAYER_CHECKOUT_ENABLED` are distinct switches. Keep the blocking guards required and receipt recovery enabled. Confirm live age assurance before adult introductions, and validate prices and financial controls before enabling checkout. Historic receipts remain accessible when new charging is switched off.
- The bot sends photos/videos and a generic inbox notice; it never shows a price at the point of payment, issues an invoice, or routes to a wallet or checkout. Paid checkout is solely a standalone website action. Verify [Telegram's payment terms](https://telegram.org/tos/bot-developers#6-payments) separately before adding any digital sale to its bot or Mini App.
- Verify two controlled accounts through the real bot before public rollout. The integrated automated journey uses signed fixture sessions, a disposable database and simulated Telegram sends. Nothing in that test contacts users, funds agents, or proves live age verification.
