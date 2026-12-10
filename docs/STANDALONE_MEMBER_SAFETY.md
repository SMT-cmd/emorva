# Standalone introductions and private sharing

New standalone website requests use the existing member search and availability APIs. With `WEBSITE_CONNECTIONS_ENABLED=true`, the request and its standalone checkout marker are created in one database batch. This setting requires `MEMBER_BLOCKING_GUARDS_REQUIRED=true` and the baseline website and member blocking schemas. Keep the connection marker guards enabled whenever tagged requests exist. Checkout has separate flags and approval requirements.

The recipient can decline or accept. A standalone acceptance sets `pending_payment` and records the recipient's approval. Either member can withdraw before settlement. The sender's approval is recorded when sending the request. Signed Mini App requests keep their independent workflow and cannot change tagged website requests. Optional Telegram notifications use the peer's existing opt-in and send a standalone website reminder for tagged requests. The founder has no role in approving ordinary introductions.

## Phone sharing

`WEBSITE_CONTACT_RELEASE_ENABLED=true` requires the two connection flags above. Each member uses Private Details to save a phone number and must explicitly grant permission for that exact number on the introduction. The member can withdraw permission on the same request. Replacing or clearing a stored phone makes existing consent unusable.

The website returns a peer's current approved phone only to an eligible participant after both parties consent and a completed, unreversed website spend. The request must still be current and the pair unblocked. The read rechecks authorization before returning plaintext. Signed Mini App requests never return a phone number. Consent, mutual interest and checkout are separate choices.

## Private media

Apply `database/staged/member-media-scan.sql` after baseline schemas and prior continuation prerequisites. `MEMBER_MEDIA_ENABLED=true` requires private R2 binding `PROFILE_MEDIA`, a private service binding `PROFILE_MEDIA_SCANNER`, `MEMBER_BLOCKING_GUARDS_REQUIRED=true`, and both media moderation and playback flags plus delegated operations roles. The scanner accepts only bounded media bytes at `POST https://scanner.internal/v1/scan` with the declared MIME type. It returns 204 after completing trusted screening, 422 to reject a file, and an error status when unavailable. Size, content signatures and missing scanner responses are checked independently. The scanner receives no member identifier or original filename.

Screened files enter a hidden pending queue with a receipt for the exact stored object version. A current Trust and Safety reviewer must open that same private object and confirm review. Approval leaves the file hidden. The owner can explicitly share approved media with a single eligible mutually accepted connection or revoke access. The standalone website serves media through an authenticated route and checks the pair, receipt, current approval, grant and object version on each request, including video byte ranges. A revoked grant, withdrawn or expired connection, changed object, failed eligibility or reciprocal block ends future access. Downloads or copies already made are outside Emorva's control.

The Mini App can submit files and read its own review status after its normal signed authorization. Private connection playback and grant management use the standalone website. No public gallery, direct public bucket link or automatic media delivery is created.

## Verification and hold points

Run `node --import tsx --test tests/member-safety-release.test.js` against the disposable SQLite and private R2/scanner fixtures. It checks peer-directed notice, replay and expiry, channel separation, a completed credit spend with independent bilateral contact consent, phone replacement, scanner refusal, review permissions, ETag and byte-range handling, grant revocation, and a block committed while retrieving media.

The project Cloudflare operator and Trust and Safety lead must configure the private bucket, connect and validate the real scanning service, establish media retention and reviewer coverage, and demonstrate private intake and playback in a hosted pilot before enabling media. Physical Telegram webview and Android Chrome intake checks remain separate from synthetic acceptance. No production gate changes were made.

[Cloudflare private R2 binding](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/)
[Cloudflare service bindings](https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/http/)
