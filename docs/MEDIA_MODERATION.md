# Private profile-media moderation

The review route requires `MEDIA_MODERATION_ENABLED=true` and `OPERATIONS_ROLES_ENABLED=true`, a standalone website session, an active member account, and an explicit, unrevoked `trust_safety` grant. Founder status or a `finance` grant does not authorize routine media review. Private playback additionally requires `MEDIA_MODERATION_PLAYBACK_ENABLED=true` and the private R2 `PROFILE_MEDIA` binding. Reviewers' own records aren't included. The same role is checked in the database when a queue, playback receipt, or media decision is created. Existing public and member routes are unchanged.

Review shows an opaque record ID, media type, creation time and whether it is eligible to open. The API never returns a Telegram ID/file ID, R2 object key, public URL, or member contact data. Private playback checks the object's member-owned key, accepted format, size, current storage metadata, uploader's active verified-adult status, and current pending state. Video playback permits bounded single-byte ranges. The reviewer must open the current matching object and explicitly attest to review before approving. A metadata-only Telegram record cannot be approved.

Decisions are append-only and move media from pending to approved or rejected. Both outcomes force the audience to hidden; no discovery opt-in, viewer grant, notification, or contact access is created by this flow. Do not use reviewer playback as proof that member playback or Telegram intake is wired.

Before real use: apply the staged schema after the base, member, connection-workflow, founder-role and operations-role schemas, verify R2 remains private, rehearse the real upload and quarantine/scanning path, confirm review access and media behavior in a hosted authenticated pilot, and prove owner-controlled opt-in and revocation in the separate member-visible playback paths. Neither feature flag is enabled by this change.

## Release evidence

- **MAB-09-10, MAB-12-10:** review queue, explicit cancel/approval/rejection, file availability states, and a recorded audit decision. Approval and publication are separate.
- **MAB-15-06:** synthetic R2 playback and format, size, key scope, byte-range, ETag and access checks passed. Real upload scanning and production private bucket evidence remain open.
- **MAB-15-09:** the local fixture denies unverified uploaders' preview and prevents publication. Production verification provider, retention policy and independent review are not claimed.

Run `node --import tsx --test tests/media-moderation.test.js` for the synthetic SQLite/R2 fixture tests.

## Member reports

Report review also requires a current `trust_safety` grant, plus `MEMBER_REPORTS_ENABLED=true` and `REPORT_REVIEW_ENABLED=true`. Reviewers cannot list or close cases in which they are the reporter or reported member. The queue shows only case metadata, not the reporter's identity. Closure and its staff audit entry are one database transaction; a role revoked before that transaction cannot close the case. Closing a report does not authorize any connection, publish any media, change a member's eligibility, or move credits.

Run `node --import tsx --test tests/media-moderation.test.js tests/report-review.test.js` to check active delegation, denial of non-operators and Finance users, cross-origin denial, conflicts of interest, and revocation immediately before audited writes or private playback.

## Member withdrawal

After applying `staged/member-media-withdrawal.sql`, the separate `MEMBER_MEDIA_WITHDRAWAL_ENABLED` flag permits signed-in website members to withdraw their own website-uploaded photo or video, even if media intake is off. It atomically revokes all shares and removes the item from playback, review, and member listings. A repeat after an unclear response returns the completed state. It does not erase retained evidence or copies already shared outside Emorva. Do not enable it until the migration is applied to the intended environment. Kept off in production during engineering.
