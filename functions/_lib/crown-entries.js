import {validateFocus,insertFocus} from "./crown-portrait-position.js";
import {channelConsentVersion} from "./crown-channel-consent.js";
import {fylConsentVersion} from "./crown-fyl-consent.js";
import { ApiError } from "./auth.js";
export const slugOK = (x) =>
  typeof x === "string" && /^[a-z0-9-]{1,48}$/.test(x);
export const entryState = (e) =>
  !e
    ? null
    : e.withdrawn_ms != null
      ? "withdrawn"
      : e.approved_ms != null
        ? "approved"
        : "pending";
export function validatePortrait(data) {
  const name = String(data.name ?? "")
    .trim()
    .normalize("NFC");
  if (data.consent !== true || !/^[\p{L}][\p{L}\p{M} ’'-]{1,35}$/u.test(name))
    throw new ApiError(
      400,
      "Use a first name or nickname and confirm publication.",
    );
  if (
    typeof data.photo !== "string" ||
    !/^data:image\/jpeg;base64,[a-zA-Z0-9+/]{4,262144}={0,2}$/.test(data.photo)
  )
    throw new ApiError(400, "Choose a smaller photo.");
  let bytes;
  try {
    bytes = Uint8Array.from(atob(data.photo.slice(23)), (x) => x.charCodeAt(0));
  } catch {
    throw new ApiError(400, "Choose a readable photo.");
  }
  if (
    bytes.length > 196608 ||
    bytes.length < 128 ||
    bytes[0] !== 255 ||
    bytes[1] !== 216 ||
    bytes.at(-2) !== 255 ||
    bytes.at(-1) !== 217
  )
    throw new ApiError(400, "Choose a valid JPEG photo.");
  return { name, bytes };
}
export async function submitEntry(db, round, member, data, now, directRules=null, channelEnabled=false, fylChatId=null) {
  const { name, bytes } = validatePortrait(data);
  const focus=validateFocus(data.focus);
  if(channelEnabled&&data.channelAnnouncementConsent===true&&data.channelAnnouncementConsentVersion!==channelConsentVersion)throw new ApiError(409,"Confirm the current optional Telegram announcement preference.");
  if(data.fylAnnouncementConsent===true&&(!fylChatId||data.fylAnnouncementConsentVersion!==fylConsentVersion))throw new ApiError(409,"Confirm the current optional FYL Connect announcement preference.");
  const key = crypto.randomUUID() + ".jpg",
    slug = crypto.randomUUID().slice(0, 13);
  if(directRules&&(!/^[a-f0-9]{64}$/.test(directRules.digest||"")||data.acceptEntryRules!==true||data.rulesDigest!==directRules.digest))
    throw new ApiError(409,"Read and accept the published contest rules before entering.");
  const result = await db.batch([
    db
      .prepare(
        `INSERT OR IGNORE INTO crown_entries(round_id,slug,member_id,display_name,photo_key,consent_ms)
    SELECT id,?,?,?,?,? FROM crown_rounds WHERE id=? AND enabled=1 AND opens_ms<=? AND closes_ms>?`,
      )
      .bind(slug, member.id, name, key, now, round, now, now),
    db
      .prepare(
        "INSERT INTO crown_photos SELECT photo_key,? FROM crown_entries WHERE photo_key=?",
      )
      .bind(bytes.buffer, key),
    ...insertFocus(db,key,focus,"crown_entries"),
    ...(channelEnabled&&data.channelAnnouncementConsent===true?[db.prepare(`INSERT INTO crown_channel_announcement_consents(round_id,slug,consent_ms,consent_version)
      SELECT round_id,slug,?,? FROM crown_entries WHERE photo_key=?`).bind(now,channelConsentVersion,key)]:[]),
    ...(fylChatId&&data.fylAnnouncementConsent===true?[db.prepare(`INSERT INTO crown_fyl_announcement_consents(round_id,slug,consent_ms,consent_version,chat_id) SELECT round_id,slug,?,?,? FROM crown_entries WHERE photo_key=?`).bind(now,fylConsentVersion,fylChatId,key)]:[]),
    ...(directRules?[db.prepare(`INSERT INTO crown_direct_entry_consents(round_id,slug,rules_digest,accepted_ms)
      SELECT round_id,slug,?,? FROM crown_entries WHERE photo_key=?`).bind(directRules.digest,now,key)]:[]),
  ]);
  if (!result[0].meta.changes)
    throw new ApiError(
      409,
      "Entries have closed or you already entered this round. Refresh to check.",
    );
  return slug;
}

export async function moderate(db, round, slug, action, actor, now,expectedPhotoKey=null) {
  if (!slugOK(slug) || !["approve", "decline", "withdraw"].includes(action))
    throw new ApiError(400, "Choose an entry.");
  const owner = action === "withdraw";
  const change = owner
    ? "withdrawn_ms=?"
    : action === "approve"
      ? "approved_ms=?"
      : "withdrawn_ms=?";
  const check = owner ? "member_id=?" : "approved_ms IS NULL AND (? IS NULL OR photo_key=?)";
  const args = [now, round, slug, ...(owner ? [actor] : [expectedPhotoKey,expectedPhotoKey])];
  const steps = [
    db
      .prepare(
        `UPDATE crown_entries SET ${change} WHERE round_id=? AND slug=? AND withdrawn_ms IS NULL AND ${check}`,
      )
      .bind(...args),
  ];
  if (!owner)
    steps.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO crown_reviews SELECT photo_key,?,?,?
   FROM crown_entries WHERE round_id=? AND slug=? AND changes()=1`,
        )
        .bind(action, actor, now, round, slug),
    );
  if (action !== "approve")
    steps.push(
      db
        .prepare(
          `DELETE FROM crown_photos WHERE photo_key IN
   (SELECT photo_key FROM crown_entries WHERE round_id=? AND slug=? AND withdrawn_ms IS NOT NULL)`,
        )
        .bind(round, slug),
    );
  const result = await db.batch(steps);
  if (!result[0].meta.changes)
    throw new ApiError(409, "The entry has changed. Refresh the list.");
}
