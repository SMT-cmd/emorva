import {validateFocus,insertFocus,withPortraitPositions,changePracticePosition} from "./crown-portrait-position.js";
import { crownPracticeHost } from "./crown-environment.js";
import { maximumVotes, qualification } from "../../shared/crown-rules.ts";
import { ApiError, bodyJson } from "./auth.js";
import { sameOrigin } from "./telegram-web-session.js";
import { validatePortrait } from "./crown-entries.js";
import { getWebsiteMember } from "./website-member.js";
import { founderAccess } from "./founder-access.js";
const publicSite = url => ["emorva.afrinethub.com.ng","emorva.pages.dev"].includes(url.hostname);
export async function withdrawRetiredPractice(env,request,slug){
 const member=await getWebsiteMember(request,env);
 if(!member?.id)throw new ApiError(401,"Sign in to remove your practice entry.");
 if(typeof slug!=="string"||!/^[a-f0-9]{20}$/.test(slug))throw new ApiError(400,"Choose a valid entry.");
 const result=await env.DB.prepare("DELETE FROM crown_practice WHERE owner=? AND slug=?").bind(await digest("member:"+member.id),slug).run();
 if(!result.meta?.changes)throw new ApiError(404,"Practice entry not found.");
 return {ok:true};
}
const lifetime = 30 * 86400000;
export const practice = url => crownPracticeHost(url.hostname);
const headers = {
  "cache-control": "private, no-store",
  "x-content-type-options": "nosniff",
  "x-robots-tag": "noindex",
};
const keyName = "__Host-crown-practice";
const valid = (x) =>
  typeof x === "string" &&
  /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(x);
async function digest(token) {
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(token),
  );
  return Array.from(new Uint8Array(hash), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
}
export async function standings(db, now) {
  return withPortraitPositions(db,(
    await db
      .prepare(
        `SELECT *,RANK() OVER (ORDER BY votes DESC) position FROM (
 SELECT p.slug,p.display_name,p.photo_key,COALESCE(SUM(v.votes),0) votes
 FROM crown_practice p LEFT JOIN crown_practice_votes v ON v.slug=p.slug
 WHERE p.expires_ms>? GROUP BY p.slug) ORDER BY votes DESC,slug`,
      )
      .bind(now)
      .all()
  ).results.map(qualification));
}
export async function trial({ request, env }) {
  const db = env.DB,
    url = new URL(request.url),
    now = Date.now();
  if (!practice(url) || !db) throw new ApiError(404, "Open the practice link.");
  const photo = url.searchParams.get("photo");
  if (photo && request.method === "GET") {
    const row = await db
      .prepare(
        "SELECT jpeg FROM crown_practice WHERE photo_key=? AND expires_ms>?",
      )
      .bind(photo, now)
      .first();
    if (!row) throw new ApiError(404, "Picture removed.");
    return new Response(new Uint8Array(row.jpeg), {
      headers: {
        ...headers,
        "Content-Type": "image/jpeg",
        "content-security-policy": "default-src 'none'",
      },
    });
  }
  const memberEntry = publicSite(url);
  const managing = url.searchParams.get("manage") === "1";
  if (managing && !(await founderAccess(request,env))?.memberId)
    throw new ApiError(403,"Sign in to the founder desk first.");
  const member = memberEntry && !managing ? await getWebsiteMember(request,env) : null;
  const cookie = (request.headers.get("cookie") || "")
    .split(/;\s*/)
    .find((s) => s.startsWith(keyName + "="))
    ?.slice(keyName.length + 1);
  let token = valid(cookie) ? cookie : crypto.randomUUID(),
    owner = await digest(member ? "member:"+member.id : token);
  const respond = (data) =>
    Response.json(data, {
      headers: memberEntry ? headers : {
        ...headers,
        "set-cookie":
          keyName +
          "=" +
          token +
          "; Secure; HttpOnly; Path=/; SameSite=Lax; Max-Age=2592000",
      },
    });
  if (request.method === "POST") {
    sameOrigin(request);
    const b = await bodyJson(request, 269000);
    if (b.round !== "practice")
      throw new ApiError(409, "Refresh the practice page.");
    if (managing) {
      if (b.action !== "decline" || !/^[a-f0-9]{20}$/.test(b.slug))
        throw new ApiError(400,"Select a published practice entry.");
      await db.prepare("DELETE FROM crown_practice WHERE slug=?").bind(b.slug).run();
      return respond({ok:true});
    }
    if (memberEntry && b.action !== "vote" && !member)
      throw new ApiError(401,"Sign in to manage your entry.");
    if (b.action === "enter") {
      if (!memberEntry && !valid(cookie))
        throw new ApiError(400, "Enable cookies, reload and retry.");
      const { name, bytes } = validatePortrait(b);
      const slug = crypto.randomUUID().replaceAll("-", "").slice(0, 20);
      const key=crypto.randomUUID()+".jpg", focus=validateFocus(b.focus);
      const result = await db.batch([
        db.prepare("DELETE FROM crown_practice WHERE expires_ms<=?").bind(now),
        db
          .prepare(
            `INSERT OR IGNORE INTO crown_practice SELECT ?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM crown_practice)<150`,
          )
          .bind(
            slug,
            owner,
            name,
            key,
            bytes.buffer,
            now,
            now + lifetime,
          ),
        ...insertFocus(db,key,focus,"crown_practice"),
      ]);
      if (!result[1].meta.changes)
        throw new ApiError(
          409,
          "Refresh to check your entry. This test is limited to 150 active participants.",
        );
    } else if (b.action === "position") {
      await changePracticePosition(db,{slug:b.slug,owner,focus:b.focus,now});
    } else if (b.action === "withdraw") {
      const result = await db
        .prepare("DELETE FROM crown_practice WHERE owner=? AND slug=?")
        .bind(owner, b.slug)
        .run();
      if (!result.meta.changes)
        throw new ApiError(
          403,
          memberEntry ? "Sign in with the account you registered with." : "Open this page in the browser you registered with.",
        );
    } else if (b.action === "vote") {
      if (
        !Number.isSafeInteger(b.votes) ||
        b.votes < 1 ||
        b.votes > maximumVotes ||
        !valid(b.token) ||
        typeof b.slug !== "string"
      )
        throw new ApiError(400, "Choose 1 to 1,000 votes.");
      const result = await db
        .prepare(
          `INSERT OR IGNORE INTO crown_practice_votes SELECT ?,slug,?,? FROM crown_practice
 WHERE slug=? AND expires_ms>? AND (SELECT COUNT(*) FROM crown_practice_votes WHERE slug=?)<10000`,
        )
        .bind(b.token, b.votes, now, b.slug, now, b.slug)
        .run();
      if (
        !result.meta.changes &&
        !(await db
          .prepare(
            "SELECT 1 FROM crown_practice_votes WHERE token=? AND slug=? AND votes=?",
          )
          .bind(b.token, b.slug, b.votes)
          .first())
      )
        throw new ApiError(
          409,
          "Voting unavailable. Refresh to check the entry.",
        );
    } else throw new ApiError(400, "Unknown practice action.");
    return respond({ ok: true });
  }
  const mine = await db
    .prepare(
      "SELECT slug,expires_ms FROM crown_practice WHERE owner=? AND expires_ms>?",
    )
    .bind(owner, now)
    .first();
  const entries = await standings(db,now);
  return respond({
    memberEntry, admin: managing, queue: managing ? entries : undefined,
    practice: true,
    phase: "open",
    round: "practice",
    signedIn: !memberEntry || !!member,
    mine: mine ? "approved" : null,
    slug: mine?.slug,
    end: mine?.expires_ms,
    entries,
  });
}
