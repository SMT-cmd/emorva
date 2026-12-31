import {FRAME_SRC,positionCss} from "../../../shared/crown-portrait.ts";
import { crownVotingWindow } from "../../_lib/crown-onboarding-schedule.js";
import { crownProductionHost } from "../../_lib/crown-environment.js";
import { amounts } from "../../../shared/crown-rules.ts";
import { practice, standings } from "../../_lib/crown-practice.js";
import { sandbox } from "../../_lib/crown-checkout.js";
import { leaderboard, quote } from "../../_lib/crown.js";
import { liveCrownConfig,liveCrownPublic,crownStore,crownRules,liveLeaderboard,crownCollecting } from "../../_lib/crown-build-wave.js";

const escape = (x) =>
  String(x)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

export async function onRequestGet({ env, params, request }) {
  const url = new URL(request.url);
  const fyl=url.searchParams.getAll("agentInvite").length===1&&url.searchParams.get("agentInvite")==="fyl-connect";
  const crownHome=fyl?"/fyl-connect/crown":"/crown", memberHome=fyl?"/fyl-connect":"/app";
  const joinHref=fyl?"/fyl-connect?return=%2Fcrown":"/sign-in/email?mode=signup&amp;return=/crown";
  const voteInvite=fyl?"&amp;agentInvite=fyl-connect":"";
  const unavailable = () =>
    new Response(
      `<!doctype html><meta name="viewport" content="width=device-width"><title>Emorva Crown</title><h1>Entry unavailable</h1><p>This entry may have been withdrawn or the round has ended.</p><a href="${crownHome}">See current entries</a>`,
      {
        status: 404,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
        },
      },
    );
  const config=liveCrownConfig(env,url.origin), live=liveCrownPublic(env,config);
  if (crownProductionHost(url.hostname) && !live) return unavailable();
  const trial = !live && practice(url) && params.round === "practice";
  const db=live ? await crownStore(config) : env.CROWN_PREVIEW_DB;
  const now=Date.now();
  if (!trial && !live && (env.CROWN_PREVIEW !== "enabled" || !db))
    return unavailable();
  const { round, slug } = params;
  if (![round, slug].every((v) => /^[a-z0-9-]{1,48}$/.test(v)))
    return unavailable();
  const liveRound = trial
    ? { id: round }
    : await db.prepare(
        "SELECT id,opens_ms,closes_ms FROM crown_rounds WHERE enabled=1 AND opens_ms<=? ORDER BY opens_ms DESC LIMIT 1",
      )
        .bind(now)
        .first();
  const rules=live ? await crownRules(db,liveRound,env,now) : null;
  if (liveRound?.id !== round || (live && !rules)) return unavailable();
  const paid=live && (await crownVotingWindow(db,env,liveRound,now)).open && crownCollecting(env,config);
  const test =
    sandbox(env, new URL(request.url).origin) &&
    liveRound.closes_ms > Date.now();
  const entries = trial
    ? await standings(env.DB, Date.now())
    : live ? await liveLeaderboard(db,round,config.mode==="paystack-direct"?rules.digest:null) : await leaderboard(db, round);
  const entry = entries.find((e) => e.slug === slug);
  if (!entry || !/^[a-z0-9_-]+\.(jpg|webp|png)$/i.test(entry.photo_key))
    return unavailable();
  const name = escape(entry.display_name);
  const photo = escape(
    new URL("/api/crown?photo=" + encodeURIComponent(entry.photo_key), live?"https://emorva.afrinethub.com.ng":url.origin).href,
  );
  const raw = url.searchParams.get("votes") ?? (live?"2":"100");
  if (!/^(?:[1-9][0-9]{0,2}|1000)$/.test(raw) || (live && Number(raw)<2))
    return new Response(live?"Choose 2 to 1,000 votes.":"Choose 1 to 1,000 votes.", { status: 400 });
  const { votes } = quote(Number(raw));
  const shareUrl=new URL("/vote/"+round+"/"+slug,live?"https://emorva.afrinethub.com.ng":url.origin).href;
  const shareCanonical=escape(shareUrl);
  const publicShare=fyl?shareUrl+"?agentInvite=fyl-connect":shareUrl;
  const photoMime=entry.photo_key.toLowerCase().endsWith(".webp")?"image/webp":entry.photo_key.toLowerCase().endsWith(".png")?"image/png":"image/jpeg";
  const description=escape(trial?"Free test votes · No payments or prize":live?(paid?"Vote for "+entry.display_name+" on Emorva Crown. Free entry for eligible women aged 18+.":"Meet this approved Emorva Crown contestant. Voting is not open. Free entry for eligible women aged 18+."):"Emorva Crown preview");
  const shareText="Support "+entry.display_name+" on Emorva Crown";
  const whatsApp=escape("https://wa.me/?text="+encodeURIComponent(shareText+" "+publicShare));
  const xShare=escape("https://twitter.com/intent/tweet?text="+encodeURIComponent(shareText)+"&url="+encodeURIComponent(publicShare));
  const format = (n) => n.toLocaleString("en-NG");
  const nonce = crypto.randomUUID();
  const title = trial
    ? "Vote for " + name + " · Emorva Crown practice"
    : "Support " + name + " • Emorva Crown";
  const receipt =
    trial && url.searchParams.has("receipt")
      ? await env.DB.prepare(
          "SELECT votes FROM crown_practice_votes WHERE token=? AND slug=?",
        )
          .bind(url.searchParams.get("receipt"), slug)
          .first()
      : null;
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${title}</title>
<link rel="canonical" href="${shareCanonical}">
<meta property="og:type" content="website"><meta property="og:site_name" content="Emorva Crown">
<meta property="og:url" content="${escape(publicShare)}"><meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:image" content="${photo}"><meta property="og:image:secure_url" content="${photo}"><meta property="og:image:type" content="${photoMime}"><meta property="og:image:alt" content="Approved contest portrait">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${title}"><meta name="twitter:description" content="${description}"><meta name="twitter:image" content="${photo}">
<link rel="stylesheet" href="/assets/crown-portrait.css">
<style>
*{box-sizing:border-box}body{margin:auto;max-width:540px;background:#24101d;color:#fff4ec;font:16px/1.5 system-ui;padding:24px}
body{overflow-wrap:anywhere}header,form,li{display:flex;align-items:center;justify-content:space-between;gap:12px}
header,b{color:#f5cc88}header{position:sticky;top:0;z-index:10;background:#24101d;padding:12px 0;margin-bottom:16px;border-bottom:1px solid #654059}header a{color:#f5cc88;text-decoration:none;font-size:14px}header .brand{display:flex;align-items:center;gap:8px;font-weight:700}header .brand img{width:27px;height:27px;object-fit:contain;border-radius:0}img{width:100%;height:36vh;object-fit:contain;object-position:50% 25%;border-radius:18px}
h1,h2{font:normal 2.6rem Georgia;margin:16px 0 6px}h2{font-size:1.6rem}
section{background:#412237;padding:18px;border-radius:16px;margin:20px 0}
input,button{font:inherit;padding:10px;border:0;border-radius:8px;width:100%;min-width:0}button{background:#f5cc88;color:#24101d;font-weight:bold}
ol{padding:0}li{padding:10px 0;border-bottom:1px solid #654059}small{color:#ecd7df}
.packs{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:5px;margin:16px 0}
.packs button{font-size:14px;padding:12px 0;border:1px solid #af8a89;background:none;color:#fff}
.packs button[aria-pressed=true]{background:#f5cc88;color:#24101d}
small{display:block}button{cursor:pointer}button:disabled{opacity:.55}#cost{font-size:14px}.actions{display:flex;gap:10px;flex-wrap:wrap;margin:20px 0}.actions a,.vote-cta{color:#24101d;background:#f5cc88;text-decoration:none;padding:10px 16px;border-radius:8px;font-weight:700;display:inline-block}.actions a{background:transparent;color:#fff4ec;border:1px solid #af8a89;font-weight:500}a:focus-visible,button:focus-visible{outline:2px solid #fff4ec;outline-offset:4px}
</style></head><body>
<header><a class="brand" href="${crownHome}"><img src="/assets/emorva-mark.png" alt="">Emorva Crown</a>${!live?`<small>${trial?"Practice":"Preview"} · 18+</small>`:`<a href="${memberHome}">Member space</a>`}</header>
<figure class="crown-portrait crown-portrait-large"><span class="crown-photo-window"><img class="crown-photo" style="object-position:${positionCss(entry.focus)}" alt="Contest portrait of ${name}" src="${photo}" decoding="async"></span><img class="crown-frame" alt="" aria-hidden="true" src="${FRAME_SRC}" width="1080" height="1350"></figure><h1>${name}</h1>
${receipt ? `<p role="status" style="color:#b9f5cc">Counted ${format(receipt.votes)} test votes. You paid ₦0.</p>` : ""}<b>${format(entry.votes)} ${entry.votes===1?"vote":"votes"}</b>
${
  trial
    ? `<section><strong>Cast free test votes</strong><p>Up to 1,000 votes at a time. You can vote again. No charge or cash prize.</p><div class="packs" role="group" aria-label="Quick choices">${amounts.map(n=>`<button type="button" data-count="${n}">${format(n)}</button>`).join("")}</div><label for="qty">Number of votes</label><form id="support"><input id="qty" required inputmode="numeric" type="number" min="1" max="1000" value="${votes}"><button>${receipt?"Vote again":"Vote"}</button></form><p id="cost"></p><strong role="status" id="result"></strong></section>
<script nonce="${nonce}">
const form=document.querySelector("#support"),qty=document.querySelector("#qty"),result=document.querySelector("#result"),button=form.querySelector("button");
let token=crypto.randomUUID();
const packs=[...document.querySelectorAll("[data-count]")];
for(const pack of packs) pack.onclick=()=>{if(!button.disabled){qty.value=pack.dataset.count;qty.oninput()}};
function cost(){for(const pack of packs)pack.setAttribute("aria-pressed",String(qty.value===pack.dataset.count));document.querySelector("#cost").textContent=qty.value && qty.validity.valid?"₦"+(Number(qty.value)*50).toLocaleString("en-NG")+" at ₦50 each · You pay ₦0":"Enter 1 to 1,000 whole votes."}
qty.oninput=()=>{token=crypto.randomUUID();cost();result.textContent=""};cost();
form.onsubmit=async e=>{
e.preventDefault();if(button.disabled)return;
button.disabled=qty.disabled=true;result.textContent="Counting…";
try{
const r=await fetch("/api/crown",{method:"POST",referrerPolicy:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"vote",round:"practice",slug:"${slug}",votes:Number(qty.value),token}),signal:AbortSignal.timeout(15000)});
const data=await r.json();if(!r.ok||!data.ok){result.textContent=data.error||"Please retry.";return}
const next=new URL(location.href);next.search="?receipt="+token+"&votes="+qty.value;result.textContent="Votes counted. Updating…";location.replace(next.href);return;
}catch{result.textContent="Couldn’t confirm. Retry to check the same vote."}
finally{button.disabled=qty.disabled=false}
};
</script>`
    : `${paid||test?'<section><a class="vote-cta" href="/crown?round='+round+'&amp;entry='+slug+'&amp;votes='+votes+voteInvite+'#votes">'+(paid?"Vote for "+name:"Try test checkout")+'</a></section>':"<p>Voting is not open.</p>"}`
}
<div class="actions"><a href="${whatsApp}" target="_blank" rel="noopener noreferrer">Share on WhatsApp</a><a href="${xShare}" target="_blank" rel="noopener noreferrer">Share on X</a></div>
<p><a style="color:#f5cc88" href="${crownHome}#leaderboard">All contestants</a> · <a style="color:#f5cc88" href="${joinHref}">Join Crown</a></p><p><a style="color:#f5cc88" href="${crownHome}#crown-rules">Competition rules</a></p></body></html>`,
    {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "Content-Security-Policy":
          "default-src 'none'; script-src 'nonce-" +
          nonce +
          "'; connect-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
      },
    },
  );
}
