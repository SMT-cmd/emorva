# Private profile-media moderation

This review route is disabled unless `MEDIA_MODERATION_ENABLED=true`. It requires the existing founder session and an active or explicitly paired database founder role. Private review playback additionally requires `MEDIA_MODERATION_PLAYBACK_ENABLED=true` and the private R2 `PROFILE_MEDIA` binding. The founder's own records aren't included. Existing public or member routes are not changed.

Review shows an opaque record ID, media type, creation time and whether it is eligible to open. The API never returns a Telegram ID/file ID, R2 object key, public URL, or member contact data. Private playback checks the object's member-owned key, accepted format, size, current storage metadata, uploader's active verified-adult status, and current pending state. Video playback permits bounded single-byte ranges. The reviewer must open the current matching object and explicitly attest to review before approving. A metadata-only Telegram record cannot be approved.

Decisions are append-only and move media from pending to approved or rejected. Both outcomes force the audience to hidden; no discovery opt-in, viewer grant, notification, or contact access is created by this flow. Do not use reviewer playback as proof that member playback or Telegram intake is wired.

Before real use: apply the staged schema after the base, member, connection-workflow, Telegram pairing and founder-role schemas, verify R2 remains private, rehearse the real upload and quarantine/scanning path, confirm review access and media behavior in a hosted authenticated pilot, and prove owner-controlled opt-in and revocation in the separate member-visible playback paths. Neither feature flag is enabled by this change.

## Release evidence

- **MAB-09-10, MAB-12-10:** review queue, explicit cancel/approval/rejection, file availability states, and a recorded audit decision. Approval and publication are separate.
- **MAB-15-06:** synthetic R2 playback and format, size, key scope, byte-range, ETag and access checks passed. Real upload scanning and production private bucket evidence remain open.
- **MAB-15-09:** the local fixture denies unverified uploaders' preview and prevents publication. Production verification provider, retention policy and independent review are not claimed.

Run `node --import tsx --test tests/media-moderation.test.js` for the synthetic SQLite/R2 fixture tests.
