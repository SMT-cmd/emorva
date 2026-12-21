import { sameOrigin } from "../_lib/telegram-web-session.js";
import { getWebsiteMember } from "../_lib/website-member.js";
import { ApiError, responseError } from "../_lib/auth.js";

export async function onRequestPost({ env, request }) {
  try {
    sameOrigin(request);
    if (env.MEMBER_INVITES_PREVIEW === "disabled")
      throw new ApiError(404, "Member invitations aren’t open yet.");
    const m = await getWebsiteMember(request, env);
    if (!m || m.status !== "active") throw new ApiError(403, "Sign in with an active member account.");
    const [, summary] = await env.DB.batch([
      env.DB.prepare("INSERT OR IGNORE INTO member_invite_codes VALUES(?,?)").bind(
        m.id,
        crypto.randomUUID().replaceAll("-", ""),
      ),
      env.DB.prepare(
        `SELECT c.code,COUNT(p.invited_id) AS joined,COALESCE(SUM(p.estimate_ngn),0) AS estimate
      FROM member_invite_codes c LEFT JOIN member_invitation_preview p ON p.inviter_id=c.member_id
      WHERE c.member_id=? GROUP BY c.code`,
      ).bind(m.id),
    ]);
    return Response.json(summary.results[0], { headers: { "cache-control": "private, no-store" } });
  } catch (e) {
    return responseError(e);
  }
}
