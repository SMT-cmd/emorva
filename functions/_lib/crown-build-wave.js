import {withPortraitPositions} from "./crown-portrait-position.js";
import {crownScheduleEnv,isScheduledCrown,approvedFutureRules,readCrownSchedule} from "./crown-onboarding-schedule.js";
import { ApiError } from "./auth.js";
import { slugOK } from "./crown-entries.js";
import { qualifier } from "../../shared/crown-rules.ts";
import {paystackAvailable} from "./paystack-direct.js";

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

function buildWaveCrownConfig(env, origin) {
  if (origin !== CROWN_ORIGIN || !env.CROWN_BUILD_WAVE_DB ||
      env.CROWN_BUILD_WAVE_DB === env.DB || env.CROWN_BUILD_WAVE_DB === env.CROWN_PREVIEW_DB ||
      !["kora","paystack"].includes(env.CROWN_BW_PROVIDER) || !textOK(env.CROWN_BW_ACCOUNT) ||
      !textOK(env.CROWN_BW_MERCHANT) || !secretOK(env.CROWN_BW_CALLBACK)) return null;
  return {
    db:env.CROWN_BUILD_WAVE_DB, provider:env.CROWN_BW_PROVIDER, account:env.CROWN_BW_ACCOUNT,
    merchant:env.CROWN_BW_MERCHANT, callback:env.CROWN_BW_CALLBACK, api:env.CROWN_BW_API,
  };
}
// The direct merchant is separate from Build Wave. Never fall back to a different
// merchant when the direct route was selected. Callback drain stays available
// after the separate public/collection flags are removed.
export function directCrownConfig(env,origin){
  if(origin!==CROWN_ORIGIN||env.CROWN_DIRECT_PAYSTACK_SCHEMA!=="ready"||
      !env.CROWN_BUILD_WAVE_DB||env.CROWN_BUILD_WAVE_DB===env.DB||env.CROWN_BUILD_WAVE_DB===env.CROWN_PREVIEW_DB||
      env.EMORVA_PAYSTACK_MERCHANT_ID!=="2159180")return null;
  return {mode:"paystack-direct",db:env.CROWN_BUILD_WAVE_DB,provider:"paystack",
    account:"paystack-2159180",merchant:"2159180",emailSecret:env.CROWN_DIRECT_PAYSTACK_EMAIL_SECRET};
}
export function liveCrownConfig(env,origin){
  if(env.CROWN_PAYMENT_ROUTE==="paystack-direct")return directCrownConfig(env,origin);
  if(env.CROWN_PAYMENT_ROUTE&&env.CROWN_PAYMENT_ROUTE!=="build-wave")return null;
  return buildWaveCrownConfig(env,origin);
}
// December 25 launch after actual rule publication; December 31 inclusive WAT.
export const decemberCrownRoundId="christmas-2026";
export const decemberCrownStart=Date.parse("2026-12-25T00:00:00+01:00");
export const decemberCrownLatestStart=Date.parse("2026-12-26T00:00:00+01:00");
export const decemberCrownClose=Date.parse("2027-01-01T00:00:00+01:00");
export function decemberCrownWindow(round){
  return !!round&&round.id===decemberCrownRoundId&&Number.isSafeInteger(round.opens_ms)&&
    round.opens_ms>=decemberCrownStart&&round.opens_ms<decemberCrownLatestStart&&
    round.closes_ms===decemberCrownClose;
}
export async function crownStore(config) {
  const marker = await sql(config.db,"SELECT identity FROM crown_live_meta WHERE id=1").first();
  if (marker?.identity !== "emorva-crown-build-wave-live-v1")
    throw new ApiError(503,"Competition unavailable.");
  if(config.mode==="paystack-direct"){
    const direct=await sql(config.db,"SELECT identity FROM crown_direct_meta WHERE id=1").first();
    if(direct?.identity!=="emorva-crown-direct-paystack-v1")throw new ApiError(503,"Competition unavailable.");
  }
  return config.db;
}
export function liveCrownPublic(env, config) {
  if(config?.mode==="paystack-direct")return env.CROWN_DIRECT_PAYSTACK_PUBLIC==="approved"&&
    env.CROWN_DIRECT_PAYSTACK_OWNER_RULES==="approved"&&env.CROWN_DIRECT_PAYSTACK_PRIZE_FUNDED==="approved";
  return !!config && env.CROWN_BW_PUBLIC === "approved";
}

export async function crownRules(db, round, env, now) {
  const direct=env.CROWN_PAYMENT_ROUTE==="paystack-direct";
  const future=isScheduledCrown(env,round);
  if(round&&round.id===crownScheduleEnv(env,"CROWN_SCHEDULED_ROUND_ID")&&round.id!=="christmas-2026"&&(!future||!direct))return null;
  const pinned=future?crownScheduleEnv(env,"CROWN_SCHEDULED_RULES_SHA256"):direct?env.CROWN_DIRECT_PAYSTACK_RULES_SHA256:env.CROWN_BW_RULES_SHA256;
  if (!round || !slugOK(round.id) || !/^[a-f0-9]{64}$/.test(pinned || "")||(direct&&!future&&!decemberCrownWindow(round))) return null;
  const rules = await sql(db,`SELECT content, digest FROM crown_live_rules WHERE round_id=?
    AND opens_ms=? AND closes_ms=? AND published_ms<=?`,round.id,round.opens_ms,round.closes_ms,now).first();
  if (!rules || rules.digest !== pinned ||
      await hash(rules.content) !== rules.digest) return null;
  if(future){
    if(!approvedFutureRules(env,round,rules.content)||!await readCrownSchedule(db,env,round))return null;
  }else if(direct){
    const lines=rules.content.split(/\r?\n/);
    const required=[
      "Voting closes: 31 December 2026 at 23:59:59 WAT (1 January 2027 at 00:00 WAT exclusive).",
      "Voting price: NGN 50.00 per vote; 2 to 1,000 whole votes per checkout.",
      "Contest qualification: 1500 confirmed on-time votes.",
      "Organizer-funded fixed prize: NGN 100000.00.",
    ];
    if(required.some(line=>lines.filter(x=>x===line).length!==1))return null;
  }
  if(future&&rules.digest==="993d0d078419571bb4db3dddfc81495f284d015dde05a7fc604bae543bc417da"){
    const revised=await sql(db,"SELECT content,digest FROM crown_rules_revisions WHERE round_id=? AND original_digest=? AND digest=? AND published_ms<=?",round.id,rules.digest,"801d34e94d1777c78b4e14172f3e1e1b26eb622098394c49a02dee5f51690184",now).first();
    if(!revised||await hash(revised.content)!==revised.digest||!approvedFutureRules(env,round,revised.content))return null;
    return revised;
  }
  return { content: rules.content, digest:rules.digest };
}
export function crownCollecting(env, config) {
  if(config?.mode==="paystack-direct")return liveCrownPublic(env,config)&&paystackAvailable(env)&&
    secretOK(config.emailSecret)&&config.emailSecret!==env.EMORVA_PAYSTACK_SECRET_KEY&&
    config.emailSecret!==env.EMORVA_PAYSTACK_WEBHOOK_SECRET&&
    env.CROWN_DIRECT_PAYSTACK_COLLECTION==="approved"&&env.CROWN_DIRECT_PAYSTACK_PROVIDER_APPROVAL==="approved"&&
    env.CROWN_DIRECT_PAYSTACK_RISK_OPERATIONS==="approved";
  return secretOK(config?.api) && config.api !== config.callback &&
    env.CROWN_BW_COLLECTION === "approved" &&
    env.CROWN_BW_PROVIDER_APPROVAL === "approved" &&
    env.CROWN_BW_OWNER_RULES === "approved";
}

export const validCrownPurchase = n => Number.isSafeInteger(n) && n >= 2 && n <= 1000;
export async function startCrownOrder({env,origin,round,member,body,now=Date.now(),fetcher=fetch}) {
  const config=env.CROWN_PAYMENT_ROUTE==="paystack-direct"?null:buildWaveCrownConfig(env,origin);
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
  const url=new URL(request.url), config=buildWaveCrownConfig(env,url.origin);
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
export async function liveLeaderboard(db, round, directDigest=null) {
  const {results}=await sql(db,`SELECT slug,display_name,photo_key,votes,
     RANK() OVER (ORDER BY votes DESC) as position FROM crown_live_results
     WHERE round_id=? ${directDigest?"AND EXISTS(SELECT 1 FROM crown_direct_entry_consents c WHERE c.round_id=crown_live_results.round_id AND c.slug=crown_live_results.slug AND c.rules_digest=?)":""} ORDER BY votes DESC,slug`,...(directDigest?[round,directDigest]:[round])).all();
  return withPortraitPositions(db,results.map(e=>({...e,qualified:e.votes>=qualifier,needed:Math.max(0,qualifier-e.votes)})));
}
