import { sandbox } from "../../_lib/crown-checkout.js";
import { leaderboard, quote } from "../../_lib/crown.js";

const escape = (x) =>
  String(x)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

export async function onRequestGet({ env, params, request }) {
  const unavailable = () =>
    new Response(
      '<!doctype html><meta name="viewport" content="width=device-width"><title>Emorva Crown</title><h1>Entry unavailable</h1><p>This entry may have been withdrawn or the round has ended.</p><a href="/crown">See current entries</a>',
      {
        status: 404,
        headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
      },
    );
  if (env.CROWN_PREVIEW !== "enabled" || !env.CROWN_PREVIEW_DB) return unavailable();
  const { round, slug } = params;
  if (![round, slug].every((v) => /^[a-z0-9-]{1,48}$/.test(v))) return unavailable();
  const liveRound = await env.CROWN_PREVIEW_DB.prepare(
    "SELECT id,closes_ms FROM crown_rounds WHERE enabled=1 AND opens_ms<=? ORDER BY opens_ms DESC LIMIT 1",
  )
    .bind(Date.now())
    .first();
  if (liveRound?.id !== round) return unavailable();
  const test = sandbox(env, new URL(request.url).origin) && liveRound.closes_ms > Date.now();
  const entries = await leaderboard(env.CROWN_PREVIEW_DB, round);
  const entry = entries.find((e) => e.slug === slug);
  if (!entry || !/^[a-z0-9_-]+\.(jpg|webp|png)$/i.test(entry.photo_key)) return unavailable();
  const name = escape(entry.display_name);
  const url = new URL(request.url);
  const photo = escape(new URL("/api/crown?photo=" + entry.photo_key, url).href);
  const raw = url.searchParams.get("votes") ?? "100";
  if (!/^[1-9][0-9]{0,4}$|^100000$/.test(raw))
    return new Response("Choose 1 to 100,000 votes.", { status: 400 });
  const { amount, votes } = quote(Number(raw));
  const format = (n) => n.toLocaleString("en-NG");
  const title = "Help " + name + " win ₦100,000 • Emorva Crown";
  return new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${title}</title>
<meta property="og:title" content="${title}"><meta property="og:image" content="${photo}">
<meta property="og:description" content="Contest preview • ₦50 per vote. Voting has not opened.">
<style>
*{box-sizing:border-box}body{margin:auto;max-width:540px;background:#24101d;color:#fff4ec;font:16px/1.5 system-ui;padding:24px}
body{overflow-wrap:anywhere}header,form,li{display:flex;align-items:center;justify-content:space-between;gap:12px}
header,b{color:#f5cc88}header{margin-bottom:24px}img{width:100%;height:36vh;object-fit:cover;object-position:50% 25%;border-radius:18px}
h1,h2{font:normal 2.6rem Georgia;margin:16px 0 6px}h2{font-size:1.6rem}
section{background:#412237;padding:18px;border-radius:16px;margin:20px 0}
input,button{font:inherit;padding:10px;border:0;border-radius:8px;width:100%;min-width:0}button{background:#f5cc88;color:#24101d;font-weight:bold}
ol{padding:0}li{padding:10px 0;border-bottom:1px solid #654059}small{color:#ecd7df}
</style>
<header><strong>Emorva Crown</strong><small>Preview · 18+</small></header>
<img alt="Contest portrait of ${name}" src="${photo}"><h1>${name}</h1>
<b>#${entry.position} · ${format(entry.votes)} votes</b>
<section><label for="votes">Calculate support at ₦50 per vote</label>
<form><input id="votes" type="number" name="votes" required min="1" max="100000" value="${votes}"><button>Calculate</button></form>
<p>${format(votes)} votes · <b>₦${format(amount)}</b></p>
${test ? '<a style="display:block;color:#f5cc88;padding:12px 0" href="/crown?round=' + round + "&amp;entry=" + slug + "&amp;votes=" + votes + '#votes">Try test checkout</a>' : ""}
<small>Live voting is closed. No payment will be taken. Votes never grant contact access or a prize for voters.</small></section>
<h2>Leaderboard</h2><ol>${entries
      .slice(0, 10)
      .map(
        (e) =>
          `<li><span>#${e.position} · ${escape(e.display_name)}</span><b>${format(e.votes)}</b></li>`,
      )
      .join("")}</ol>
<p><a style="color:#f5cc88" href="/crown">All contestants</a></p><p>Emorva is an adult matchmaking platform. Participation in Crown is optional.</p></html>`,
    {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "Content-Security-Policy":
          "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
      },
    },
  );
}
