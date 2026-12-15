// Test-only checkout protocol. Not a route or a live integration.
import {paymentMatchesPaystackLocalFee,reviewedPaystackCheckoutFee} from "./paystack-ngn-fee.js";
const ACCT = /^ACCT_[a-zA-Z0-9]{6,40}$/;
const REF = /^EMORVA-TEST-[a-zA-Z0-9]{16,55}$/;
const check = (ok, message) => { if (!ok) throw new Error(message) };
const int = n => Number.isSafeInteger(n) && n > 0;
const id = x => typeof x === "string" && x.trim() === x && x.length > 0 && x.length <= 100;
const stamp = s => typeof s === "string" ? Date.parse(s) : NaN;
const memberOK = m => m?.adultVerified === true && m.active === true;
function eligible(row, payerId) {
  check(row?.mode === "direct_cash_test_v1" && row.state === "accepted" &&
    row.requesterAccepted === true && row.recipientAccepted === true &&
    row.blocked === false && memberOK(row.requester) && memberOK(row.recipient) &&
    id(row.requester.id) && id(row.recipient.id) &&
    row.requester.id === payerId && row.recipient.id !== payerId,
  "Connection is not eligible");
}
function agentOK(agent, merchant) {
  return id(agent?.id) && ACCT.test(agent?.subaccountCode || "") &&
    agent?.verified === true && agent?.active === true &&
    id(agent?.revision) && agent?.merchant === merchant && agent?.mode === "test";
}
export function quoteDirectTest({ row, payerId, pricing, merchant, reference, now }) {
  eligible(row, payerId);
  check(id(row.id) && REF.test(reference) && id(merchant) && Number.isSafeInteger(now) &&
    stamp(row.expiresAt) > now, "Invalid connection or expired quote");
  const a = row.requester.agent;
  const b = row.recipient.agent;
  check(agentOK(a,merchant) && agentOK(b,merchant), "Agent settlement unavailable");
  const same = a.id === b.id;
  check(same ? a.subaccountCode === b.subaccountCode && a.revision === b.revision :
    a.subaccountCode !== b.subaccountCode, "Conflicting agent destination");
  check(pricing?.mode === "test" && id(pricing.version) && int(pricing.platformFeeKobo) &&
    int(pricing.localKobo) && int(pricing.wideKobo) && pricing.platformFeeKobo < pricing.localKobo &&
    pricing.wideKobo - pricing.platformFeeKobo >= 2, "Explicit test pricing required");
  const amount = same ? pricing.localKobo : pricing.wideKobo;
  const remainder = amount - pricing.platformFeeKobo;
  const first = same ? remainder : Math.ceil(remainder / 2);
  const snapshot = (v,share) => Object.freeze({agentId:v.id,subaccount:v.subaccountCode,revision:v.revision,share});
  const recipients = Object.freeze(same ? [snapshot(a,first)] : [snapshot(a,first),snapshot(b,remainder-first)]);
  const feeQuote=pricing.fee ? reviewedPaystackCheckoutFee({baseKobo:amount,config:pricing.fee,mode:"test"}) : null;
  return Object.freeze({ reference, connectionId:row.id, payerId, otherMemberId:row.recipient.id,
    merchant, amount:feeQuote?.totalKobo??amount, feeQuote, platformFeeKobo:pricing.platformFeeKobo, recipients,
    createdAt:now, expiresAt:Math.min(now+15*60*1000,stamp(row.expiresAt)), pricingVersion:pricing.version });
}
export function buildPaystackTestInitialize(q,email) {
  check(REF.test(q?.reference) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), "Invalid test payment data");
  return { amount:q.feeQuote?.initializeKobo??q.amount, currency:"NGN", reference:q.reference, email,
    ...(q.feeQuote?{channels:[q.feeQuote.channel]}:{}),
    split:{ type:"flat", bearer_type:"account",
      subaccounts:q.recipients.map(({subaccount,share})=>({subaccount,share})) } };
}
function identity(data,q) {
  return data?.domain==="test" && data.status==="success" && data.reference===q.reference &&
    data.amount===q.amount && data.currency==="NGN" && int(data.id) &&
    stamp(data.paid_at)>=q.createdAt && stamp(data.paid_at)<=q.expiresAt;
}
function goodSplit(split,q) {
  const rows=split?.formula?.subaccounts;
  const actual=split?.shares?.subaccounts;
  if (split?.formula?.type!=="flat" || !Array.isArray(rows) || !Array.isArray(actual) ||
      rows.length!==q.recipients.length || actual.length!==rows.length) return false;
  const fee=split.shares.paystack;
  return Number.isSafeInteger(fee) && fee>=0 && (q.feeQuote?fee===q.feeQuote.processingFeeKobo:fee<=q.platformFeeKobo) &&
    split.shares.integration===(q.feeQuote?q.platformFeeKobo:q.platformFeeKobo-fee) &&
    q.recipients.every(v=>rows.filter(r=>r.subaccount_code===v.subaccount && r.share===v.share).length===1 &&
      actual.filter(r=>r.subaccount_code===v.subaccount && r.amount===v.share).length===1);
}
// Paystack's v1 scheme signs timestamp + "." + exact raw bytes, not reserialized JSON.
// This test adapter intentionally never accepts the legacy signature as a fallback.
export function authenticateDirectTestEvent(raw,header,signingKeys,nowSeconds,merchantId) {
 return authenticatePaystackSignedEvent(raw,header,signingKeys,nowSeconds,"test",merchantId);
}
export async function authenticatePaystackSignedEvent(raw,header,signingKeys,nowSeconds,mode,merchantId) {
  if((mode!=="test"&&mode!=="live") || (mode==="live"&&!id(merchantId)))return null;
  if (!(raw instanceof Uint8Array) || raw.length>256*1024 || typeof header!=="string" ||
      header.length>4096 || !Number.isSafeInteger(nowSeconds) || !Array.isArray(signingKeys)) return null;
  const parts=header.split(",").map(s=>s.trim());
  const clocks=parts.filter(s=>s.startsWith("t="));
  if (clocks.length!==1 || !/^t=[1-9][0-9]{8,12}$/.test(clocks[0])) return null;
  const t=clocks[0].slice(2);
  if (Math.abs(nowSeconds-Number(t))>300) return null;
  const prefix=new TextEncoder().encode(t+".");
  const input=new Uint8Array(prefix.length+raw.length);
  input.set(prefix);input.set(raw,prefix.length);
  for (const part of parts) {
    const m=/^v1=(whk_[a-zA-Z0-9_-]+):([a-f0-9]{128})$/.exec(part);
    if (!m) continue;
    const match=signingKeys.find(x=>x.kid===m[1] && x.mode===mode && (merchantId==null||x.merchantId===merchantId) &&
      typeof x.secret==="string" && x.secret.startsWith("whsec_"));
    if (!match) continue;
    const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(match.secret),
      {name:"HMAC",hash:"SHA-512"},false,["verify"]);
    const tag=Uint8Array.from(m[2].match(/../g),h=>parseInt(h,16));
    if (await crypto.subtle.verify("HMAC",key,tag,input)) {
      try {const event=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(raw));
        return event?.data?.domain===mode?event:null;
      } catch {return null}
    }
  }
  return null;
}
// Caller MUST authenticate the webhook BEFORE passing it here, fetch verification
// using this draft's own Emorva merchant binding, and persist through an atomic DB
// adapter that rechecks the guards and refuses a reopened/reversed receipt.
export function decideDirectTestPayment({quote:q, authenticatedEvent, verify, row, priorReceipt, hasReview}) {
  check(q && REF.test(q.reference), "Test quote required");
  const event = authenticatedEvent?.data;
  if (q.feeQuote && authenticatedEvent?.event==="charge.success" && event?.domain==="test" &&
      event?.reference===q.reference && verify?.domain==="test" && verify?.reference===q.reference &&
      verify?.status==="success" && int(event.id) && event.id===verify.id &&
      (!paymentMatchesPaystackLocalFee(q.feeQuote,event,verify,"test") || !goodSplit(event.split,q)))return {status:"review"};
  if (authenticatedEvent?.event !== "charge.success" || !identity(event,q) ||
      !identity(verify,q) || event.id!==verify.id || !goodSplit(event.split,q))
    return {status:"unconfirmed"};
  if (hasReview || (priorReceipt && priorReceipt.state!=="confirmed")) return {status:"review"};
  if (priorReceipt) return priorReceipt.providerId===event.id && priorReceipt.reference===q.reference &&
    priorReceipt.connectionId===q.connectionId ? {status:"replayed"} : {status:"review"};
  try {
    eligible(row,q.payerId);
    check(row.id===q.connectionId && row.recipient.id===q.otherMemberId &&
      stamp(row.expiresAt)>=stamp(event.paid_at),"Connection changed");
    const a=row.requester.agent;const b=row.recipient.agent;
    check(agentOK(a,q.merchant) && agentOK(b,q.merchant),"Payee no longer eligible");
    const current=a.id===b.id?[a]:[a,b];
    check(current.length===q.recipients.length && current.every((v,i)=>v.id===q.recipients[i].agentId &&
      v.subaccountCode===q.recipients[i].subaccount && v.revision===q.recipients[i].revision) &&
      (current.length!==1 || b.subaccountCode===a.subaccountCode && a.revision===b.revision),"Payee changed");
  } catch {return {status:"review"}}
  return {status:"confirm", receipt:{ reference:q.reference, providerId:event.id, connectionId:q.connectionId,
    merchant:q.merchant, amount:q.amount, currency:"NGN", state:"confirmed" }};
}
