import { ApiError } from "./auth.js";
import { slugOK } from "./crown-entries.js";
import { qualifier } from "../../shared/crown-rules.ts";

export const CROWN_ORIGIN = "https://emorva.afrinethub.com.ng";
export const CROWN_EVENTS = "/api/crown-build-wave-events";
const WAVE = "https://buildwave.slttradehub.trade";
const PROJECT = "crown", SKU = "crown_votes", PRICE = 5000;
const hex = n => Array.from(new Uint8Array(n), x => x.toString(16).padStart(2, "0")).join("");
const bytes = new TextEncoder();
const uuid = x => typeof x === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x);
const emailOK = x => typeof x === "string" && x.length <= 254 && /^\S+@[^\s@]+\.[^\s@]+$/.test(x);
const hash = async value => hex(await crypto.subtle.digest("SHA-256", bytes.encode(value)));
const key = async secret => crypto.subtle.importKey("raw",bytes.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign","verify"]);
export async function crownSign(secret, text) {
  return hex(await crypto.subtle.sign("HMAC",await key(secret),bytes.encode(text)));
}
async function verify(secret, message, signature) {
  if (!/^[a-f0-9]{64}$/.test(signature || "")) return false;
  return crypto.subtle.verify("HMAC",await key(secret),Uint8Array.from(signature.match(/../g),x=>parseInt(x,16)),bytes.encode(message));
}
const seal = (time, path, body) => [PROJECT,time,"POST",path,body].join("\n");
const sql = (db, query, ...args) => db.prepare(query).bind(...args);
const secretOK = s => typeof s === "string" && s.length >= 32;
const textOK = s => typeof s === "string" && s.trim() === s && s.length >= 3 && s.length <= 200;

export function liveCrownConfig(env, origin) {
  if (origin !== CROWN_ORIGIN || !env.CROWN_BUILD_WAVE_DB ||
      env.CROWN_BUILD_WAVE_DB === env.DB || env.CROWN_BUILD_WAVE_DB === env.CROWN_PREVIEW_DB ||
      !["kora","paystack"].includes(env.CROWN_BW_PROVIDER) || !textOK(env.CROWN_BW_ACCOUNT) ||
      !textOK(env.CROWN_BW_MERCHANT) || !secretOK(env.CROWN_BW_CALLBACK)) return null;
  return {
    db:env.CROWN_BUILD_WAVE_DB, provider:env.CROWN_BW_PROVIDER, account:env.CROWN_BW_ACCOUNT,
    merchant:env.CROWN_BW_MERCHANT, callback:env.CROWN_BW_CALLBACK, api:env.CROWN_BW_API,
  };
}
export async function crownStore(config) {
  const marker = await sql(config.db,"SELECT identity FROM crown_live_meta WHERE id=1").first();
  if (marker?.identity !== "emorva-crown-build-wave-live-v1")
    throw new ApiError(503,"Competition unavailable.");
  return config.db;
}
export function liveCrownPublic(env, config) {
  return !!config && env.CROWN_BW_PUBLIC === "approved";
}

export async function crownRules(db, round, env, now) {
  if (!round || !slugOK(round.id) || !/^[a-f0-9]{64}$/.test(env.CROWN_BW_RULES_SHA256 || "")) return null;
  const rules = await sql(db,`SELECT content, digest FROM crown_live_rules WHERE round_id=?
    AND opens_ms=? AND closes_ms=? AND published_ms<=?`,round.id,round.opens_ms,round.closes_ms,now).first();
  if (!rules || rules.digest !== env.CROWN_BW_RULES_SHA256 ||
      await hash(rules.content) !== rules.digest) return null;
  return { content: rules.content, digest:rules.digest };
}
export function crownCollecting(env, config) {
  return secretOK(config?.api) && config.api !== config.callback &&
    env.CROWN_BW_COLLECTION === "approved" &&
    env.CROWN_BW_PROVIDER_APPROVAL === "approved" &&
    env.CROWN_BW_OWNER_RULES === "approved";
}

export const validCrownPurchase = n => Number.isSafeInteger(n) && n >= 2 && n <= 1000;
export async function startCrownOrder({env,origin,round,member,body,now=Date.now(),fetcher=fetch}) {
  const config=liveCrownConfig(env,origin);
  if (!liveCrownPublic(env,config) || !crownCollecting(env,config)) throw new ApiError(403,"Voting is closed.");
  if (!member?.id || member.status !== "active") throw new ApiError(403,"Sign in to support an entry.");
  if (!slugOK(body.slug) || !uuid(body.purchaseId) || !validCrownPurchase(body.votes) || !emailOK(body.email))
    throw new ApiError(400,"Choose 2 to 1,000 whole votes and enter a receipt email.");
  const db=await crownStore(config);
  const rules=await crownRules(db,round,env,now);
  if (!rules || body.rulesDigest!==rules.digest || body.acceptRules!==true)
    throw new ApiError(409,"Read and accept the published rules before paying.");
  const email=body.email.trim().toLowerCase();
  const reference="crown-"+body.purchaseId, amount=body.votes*PRICE;
  const emailHash=await crownSign(config.api,"crown-receipt-email:"+reference+"\n"+email);
  await sql(db,`INSERT OR IGNORE INTO crown_live_orders
    (reference, buyer, round_id, slug, votes, amount_minor, created_ms, email_hash, rules_digest, provider, account, merchant, opens_ms, closes_ms)
    SELECT ?,?,?,?,?,?,?,?,?,?,?,?,r.opens_ms,r.closes_ms FROM crown_rounds r JOIN crown_entries e ON e.round_id=r.id
    WHERE r.id=? AND e.slug=? AND r.enabled=1 AND r.opens_ms<=? AND ?<r.closes_ms
    AND e.consent_ms<=? AND e.approved_ms<=? AND e.withdrawn_ms IS NULL`,
    reference,member.id,round.id,body.slug,body.votes,amount,now,emailHash,rules.digest,config.provider,config.account,config.merchant,
    round.id,body.slug,now,now,now,now).run();
  const local=await sql(db,`SELECT order_id,state FROM crown_live_orders
    WHERE reference=? AND buyer=? AND round_id=? AND slug=? AND votes=? AND amount_minor=?
    AND email_hash=? AND rules_digest=? AND provider=? AND account=? AND merchant=?`,reference,member.id,round.id,body.slug,
    body.votes,amount,emailHash,rules.digest,config.provider,config.account,config.merchant).first();
  if (!local || local.state!=="created" || !(now<round.closes_ms))
    throw new ApiError(409,"Checkout unavailable. Check your existing order before paying again.");
  const path="/v1/orders", raw=JSON.stringify({project:PROJECT,reference,sku:SKU,amountMinor:amount,
    name:"Crown supporter",email,currency:"NGN",environment:"live"}), time=String(now);
  const response=await fetcher(WAVE+path,{method:"POST",redirect:"error",signal:AbortSignal.timeout(10000),body:raw,
    headers:{"content-type":"application/json","x-project":PROJECT,"x-time":time,
      "x-signature":await crownSign(config.api,seal(time,path,raw))}});
  if (!response.ok) throw new ApiError(502,"Checkout unavailable. No votes were added.");
  const result=await response.json();
  let dest;
  try { dest=new URL(result.checkoutUrl); } catch { throw new ApiError(502,"Checkout unavailable."); }
  if (!uuid(result.orderId) || dest.origin!==WAVE || dest.username || dest.password || dest.search || dest.hash ||
    !/^\/open\/[a-f0-9-]{72}$/.test(dest.pathname)) throw new ApiError(502,"Checkout unavailable.");
  const bound=await sql(db,`UPDATE crown_live_orders SET order_id=? WHERE reference=? AND buyer=?
    AND (order_id IS NULL OR order_id=?) RETURNING order_id`,result.orderId,reference,member.id,result.orderId).first();
  if (!bound) throw new ApiError(409,"Checkout unavailable. Check your existing order.");
  return dest.href;
}

function validEvent(v,c) {
  return v && v.project===PROJECT && v.sku===SKU && v.currency==="NGN" && v.environment==="live" &&
    v.provider===c.provider && v.account===c.account && v.merchant===c.merchant &&
    uuid(v.orderId) && typeof v.reference==="string" && v.reference.startsWith("crown-") && uuid(v.reference.slice(6)) &&
    Number.isSafeInteger(v.version) && v.version>0 && v.eventId==="bw-"+v.version &&
    Number.isSafeInteger(v.amountMinor) && validCrownPurchase(v.amountMinor/PRICE) &&
    typeof v.attempt==="string" && v.attempt.startsWith("BW-") && uuid(v.attempt.slice(3)) && ["pending","success","failed","cancelled","refunded"].includes(v.status) &&
    v.verified===(v.status!=="pending");
}
export async function applyCrownOutcome(db, config, v, now=Date.now()) {
  if (!validEvent(v,config)) throw new ApiError(409,"Unmatched delivery.");
  const current=await sql(db,`SELECT reference,version,state,provider_ref FROM crown_live_orders
    WHERE reference=? AND order_id=? AND amount_minor=? AND provider=? AND account=? AND merchant=?`,
    v.reference,v.orderId,v.amountMinor,v.provider,v.account,v.merchant).first();
  if (!current) throw new ApiError(409,"Unmatched delivery.");
  if (current.version>=v.version || current.state==="refunded" || (current.state==="success" && v.status!=="refunded"))
    return "unchanged";
  if (current.state==="success" && v.status==="refunded" && v.attempt!==current.provider_ref)
    throw new ApiError(409,"Unmatched refund attempt.");
  const isPaid=v.status==="success" &&
    Number.isSafeInteger(v.paidAtMs) && v.paidAtMs>0 && Number.isSafeInteger(v.verifiedAtMs) &&
    v.paidAtMs<=v.verifiedAtMs && v.verifiedAtMs<=now+60000;
  const paid=isPaid?v.paidAtMs:null;
  const inTime=`?3 IS NOT NULL AND ?3 >= created_ms AND opens_ms<=?3 AND ?3<closes_ms AND EXISTS(
      SELECT 1 FROM crown_rounds r JOIN crown_entries e ON e.round_id=r.id
      WHERE r.id=crown_live_orders.round_id AND e.slug=crown_live_orders.slug
      AND e.approved_ms<=?3 AND e.consent_ms<=?3
      AND e.withdrawn_ms IS NULL)`;
  const next=await sql(db,`UPDATE crown_live_orders SET version=?1,
     paid_ms=CASE WHEN ?2='success' AND ${inTime} THEN ?3 ELSE paid_ms END,
     state=CASE WHEN ?2='success' THEN CASE WHEN ${inTime} THEN 'success' ELSE 'review' END ELSE ?2 END,
     reversed_ms=CASE WHEN ?2='refunded' THEN ?4 ELSE reversed_ms END,
     provider_ref=?6,
     provider_paid_ms=CASE WHEN ?2='success' THEN ?3 ELSE provider_paid_ms END,
     provider_verified_ms=CASE WHEN ?2='success' THEN ?7 ELSE provider_verified_ms END,
     review_reason=CASE WHEN ?2='success' AND NOT(${inTime}) THEN
       CASE WHEN ?3 IS NULL THEN 'missing_verified_paid_time' ELSE 'ineligible_paid_time_or_entry' END
       ELSE NULL END
     WHERE reference=?5 AND version<?1 AND state!='refunded'
       AND (state!='success' OR (?2='refunded' AND provider_ref=?6))
     RETURNING state,paid_ms`,v.version,v.status,paid,now,v.reference,v.attempt,isPaid?v.verifiedAtMs:null).first();
  return next?.state??"unchanged";
}

async function rawBody(request) {
  if (!request.body || Number(request.headers.get("content-length"))>8192) throw new ApiError(413,"Payload too large.");
  const reader=request.body.getReader(), text=new TextDecoder("utf-8",{fatal:true});
  let raw="", size=0;
  for (;;) {
    const {done,value}=await reader.read();
    if (done) return raw+text.decode();
    size+=value.byteLength;
    if(size>8192){await reader.cancel();throw new ApiError(413,"Payload too large.");}
    raw+=text.decode(value,{stream:true});
  }
}
export async function receiveCrownOutcome({env,request,now=Date.now()}) {
  const url=new URL(request.url), config=liveCrownConfig(env,url.origin);
  if (!config || url.pathname!==CROWN_EVENTS || url.search || request.method!=="POST")
    throw new ApiError(404,"Not found.");
  const time=request.headers.get("x-time");
  if (request.headers.get("x-project")!==PROJECT || !/^\d{13}$/.test(time||"") || Math.abs(now-Number(time))>60000)
    throw new ApiError(409,"Unmatched delivery.");
  const raw=await rawBody(request);
  if (!await verify(config.callback,seal(time,CROWN_EVENTS,raw),request.headers.get("x-signature")))
    throw new ApiError(409,"Unmatched delivery.");
  let outcome;
  try {outcome=JSON.parse(raw);}catch{throw new ApiError(409,"Unmatched delivery.");}
  const db=await crownStore(config);
  await applyCrownOutcome(db,config,outcome,now);
  return new Response("Accepted",{headers:{"cache-control":"no-store","x-ack":await crownSign(config.callback,"ack:"+outcome.eventId)}});
}
export async function liveLeaderboard(db, round) {
  const {results}=await sql(db,`SELECT slug,display_name,photo_key,votes,
     RANK() OVER (ORDER BY votes DESC) as position FROM crown_live_results
     WHERE round_id=? ORDER BY votes DESC,slug`,round).all();
  return results.map(e=>({...e,qualified:e.votes>=qualifier,needed:Math.max(0,qualifier-e.votes)}));
}
