import {requiresTelegramUploadConsent,uploadConsentStatus,openUploadConsent,acceptUploadConsent} from "../../_lib/telegram-upload-consent.js";
import {
  ApiError,
  authenticate,
  bodyJson,
  boundedBody,
  responseError,
} from "../../_lib/auth.js";
import {
  requirePilotAccess,
  sameOrigin,
} from "../../_lib/telegram-web-session.js";
import { getWebsiteMember } from "../../_lib/website-member.js";
import {
  telegramAlbumEnabled,
  saveBotPortrait,
  applyAlbumPreference,
} from "../../_lib/telegram-album.js";

const reply = (value) =>
  Response.json(value, {
    headers: {
      "cache-control": "private, no-store",
      vary: "Cookie, Authorization",
    },
  });
const adult = "status='active' AND adult_assurance_status='passed'";
async function read(env, member) {
  const counts = await env.DB.prepare(
    `SELECT count(*) saved, count(share_nonce) shared,
  count(CASE WHEN media_type='photo' THEN 1 END) photos,
  count(CASE WHEN media_type='video' THEN 1 END) videos
  FROM telegram_profile_album_files WHERE member_id=? AND telegram_user_id=?`,
  )
    .bind(member.id, member.telegram_user_id)
    .first();
  return { linked: true, ...counts, ...(requiresTelegramUploadConsent(env)?{uploadConsent:(await uploadConsentStatus(env,member.telegram_user_id,member.id))==="accepted"}:{}) };
}
async function ownChat(env, member, photo, action) {
  const id = member.telegram_user_id;
  const data = new FormData();
  data.set("chat_id", id);
  data.set("protect_content", "true");
  data.set("disable_notification", "true");
  if (photo) {
    data.set("photo", photo, "portrait.jpg");
    data.set(
      "caption",
      "Your private Emorva upload. Check /album for its status.",
    );
  } else {
    data.set(
      "text",
      action === "agree" ? "You agreed to private album storage. Send photos or short videos here, or add photos on Emorva. Sharing stays optional." : action === "share"
        ? "You requested sharing of your current album for future settled connections. Check /album for confirmation."
        : "You requested private mode. Check /album for confirmation.",
    );
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 18000);
  try {
    const res = await fetch(
      "https://api.telegram.org/bot" +
        env.TELEGRAM_BOT_TOKEN.trim() +
        "/" +
        (photo ? "sendPhoto" : "sendMessage"),
      {
        method: "POST",
        body: data,
        signal: controller.signal,
        redirect: "error",
      },
    );
    if (res.status === 403)
      throw new ApiError(
        403,
        "Open @EmorvaBot and tap Start before uploading.",
      );
    if (res.status === 429)
      throw new ApiError(
        429,
        "Telegram is busy. Wait a minute and check your album.",
      );
    const response = await res.json(),
      message = response?.result;
    if (
      !res.ok ||
      !response?.ok ||
      message?.chat?.type !== "private" ||
      String(message.chat.id) !== id ||
      !Number.isSafeInteger(message.message_id) ||
      message.message_id < 1
    )
      throw Error();
    return message;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(
      502,
      "Telegram could not confirm this change. Check /album before retrying.",
    );
  } finally {
    clearTimeout(timer);
  }
}
async function pendingUploadConsentForOwner(env,m,nonce){
 return env.DB.prepare("SELECT 1 FROM staged_telegram_album_upload_consent WHERE member_id=? AND telegram_user_id=? AND prompt_nonce=? AND accepted_after_message_id IS NULL").bind(m.id,m.telegram_user_id,nonce).first();
}
async function handle({ env, request }) {
  if (!telegramAlbumEnabled(env))
    throw new ApiError(404, "Telegram albums are unavailable.");
  const write = request.method === "POST";
  let member;
  if (request.headers.has("authorization")) {
    const { telegramId } = await authenticate(request, env);
    requirePilotAccess(env, telegramId);
    member = await env.DB.prepare(
      "SELECT id,telegram_user_id,status,adult_assurance_status FROM members WHERE telegram_user_id=?",
    )
      .bind(telegramId)
      .first();
  } else {
    if (write && request.headers.get("x-emorva-album") !== "v1")
      throw new ApiError(
        401,
        "Open the Telegram Mini App to change this album.",
      );
    member = await getWebsiteMember(request, env);
  }
  if (!member) throw new ApiError(401, "Open your linked Emorva account.");
  if (!member.telegram_user_id) return reply({ linked: false });
  if (!["active","pending"].includes(member.status) || !["unverified","pending","passed"].includes(member.adult_assurance_status))
    throw new ApiError(403, "Finish your age check before using the album.");
  if (!write) return reply(await read(env, member));
  sameOrigin(request);
  let photo, action;
  if (request.headers.get("content-type") === "image/jpeg") {
    if(requiresTelegramUploadConsent(env)&&(await uploadConsentStatus(env,member.telegram_user_id,member.id))!=="accepted")
      throw new ApiError(403,"Open @EmorvaBot and tap Agree before uploading.");
    const size = Number(request.headers.get("content-length"));
    if (!Number.isSafeInteger(size) || size < 128 || size > 1500000)
      throw new ApiError(413, "Choose a smaller portrait.");
    const bytes = await boundedBody(request, size);
    if (
      bytes.length !== size ||
      bytes[0] !== 255 ||
      bytes[1] !== 216 ||
      bytes.at(-2) !== 255 ||
      bytes.at(-1) !== 217
    )
      throw new ApiError(400, "Choose a valid photo.");
    if ((await read(env, member)).photos >= 5)
      throw new ApiError(409, "Your album already has five photos.");
    photo = new Blob([bytes], { type: "image/jpeg" });
  } else {
    const body = await bodyJson(request, 300);
    action = body.action;
    if(action==="agree" && body.confirmed===true && requiresTelegramUploadConsent(env)){
      const sender=member.telegram_user_id;
      if(await uploadConsentStatus(env,sender,member.id)==="accepted")return reply(await read(env,member));
      const nonce=await openUploadConsent(env,sender);
      if(!nonce||!await pendingUploadConsentForOwner(env,member,nonce))throw new ApiError(409,"Refresh your album and try again.");
      const receipt=await ownChat(env,member,null,"agree");
      await acceptUploadConsent(env,sender,nonce,receipt.message_id);
      const result=await read(env,member);
      if(!result.uploadConsent)throw new ApiError(409,"Refresh your album to check your consent.");
      return reply(result);
    }
    if(!request.headers.has("authorization"))throw new ApiError(403,"Use Telegram to change sharing.");

    if (!["share", "private"].includes(action) || body.confirmed !== true)
      throw new ApiError(400, "Confirm your sharing choice.");
  }
  const current = await env.DB.prepare(
    "SELECT 1 FROM members WHERE id=? AND telegram_user_id=? AND " + (action==="share"?adult:"status IN ('active','pending') AND adult_assurance_status IN ('unverified','pending','passed') AND identity_status<>'rejected'"),
  )
    .bind(member.id, member.telegram_user_id)
    .first();
  if (!current) throw new ApiError(409, "Your account changed. Reopen Emorva.");
  const message = await ownChat(env, member, photo, action);
  if (photo) {
    const saved = await saveBotPortrait(env, member, message);
    if (saved !== "saved" && saved !== "duplicate")
      throw new ApiError(
        409,
        "Telegram received the photo, but it wasn’t added. Check /album.",
      );
    return reply({ ...(await read(env, member)), result: saved });
  }
  if (
    !(await applyAlbumPreference(
      env,
      member.telegram_user_id,
      message.message_id,
      action,
      member.id,
    ))
  )
    throw new ApiError(409, "Your settings changed. Check your album.");
  return reply({ ...(await read(env, member)), result: action });
}
export async function onRequestGet(context) {
  try {
    return await handle(context);
  } catch (e) {
    return responseError(e);
  }
}
export const onRequestPost = onRequestGet;
