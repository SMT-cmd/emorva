import {crownVotingWindow} from "./crown-onboarding-schedule.js";
import {ApiError} from "./auth.js";
import {slugOK} from "./crown-entries.js";
import {CROWN_ORIGIN,crownCollecting,crownRules,crownSign,crownStore,directCrownConfig,
  liveCrownPublic,validCrownPurchase} from "./crown-build-wave.js";
import {assertPaystackCapture,initializePaystack,verifyPaystack,paystackEventIdentity,paystackTransactionId,paystackCredentials} from "./paystack-direct.js";

const uuid=value=>typeof value==="string" && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
const emailOK=value=>typeof value==="string"&&value.length<=254&&/^\S+@[^\s@]+\.[^\s@]+$/.test(value);
const referenceOK=value=>typeof value==="string"&&value.startsWith("crown-direct-")&&uuid(value.slice(13));
const sql=(db,query,...args)=>db.prepare(query).bind(...args);
const urlOK=value=>{
  let url;try{url=new URL(value)}catch{return false}
  return url.origin==="https://checkout.paystack.com"&&!url.username&&!url.password&&!url.hash&&
    /^\/[A-Za-z0-9_-]{4,160}$/.test(url.pathname)&&!url.search;
};

export async function startDirectCrownOrder({env,origin,round,member,guestId,body,now=Date.now(),fetcher=fetch}){
  const config=directCrownConfig(env,origin);
  if(env.CROWN_PAYMENT_ROUTE!=="paystack-direct"||!liveCrownPublic(env,config)||!crownCollecting(env,config))
    throw new ApiError(403,"Voting is closed.");
  if(body.voterTermsVersion!=="guest-18-v1"||body.adultConfirmed!==true||member&&(member.adult_assurance_status==="failed"||!["active","pending"].includes(member.status)))
    throw new ApiError(403,"Confirm you are 18 or older to vote.");
  const buyer=member?.id||guestId;
  if(!buyer||(!member&&!/^guest:[a-f0-9]{64}$/.test(buyer)))throw new ApiError(403,"Refresh to start guest checkout.");
  if(!slugOK(body.slug)||!uuid(body.purchaseId)||!validCrownPurchase(body.votes)||!emailOK(body.email))
    throw new ApiError(400,"Choose 2 to 1,000 whole votes and enter a receipt email.");
  if(!round||now<round.opens_ms||now>=round.closes_ms)
    throw new ApiError(403,"Voting is closed.");
  const db=await crownStore(config),rules=await crownRules(db,round,env,now);
  const window=await crownVotingWindow(db,env,round,now);
  if(!window.open)throw new ApiError(403,"Voting has not opened.");
  if(!rules||!body.acceptRules||body.acceptRules!==true||body.rulesDigest!==rules.digest)
    throw new ApiError(409,"Read and accept the published rules before paying.");
  const reference="crown-direct-"+body.purchaseId, amount=body.votes*5000,email=body.email.toLowerCase();
  const emailHash=await crownSign(config.emailSecret,"crown-direct-receipt-email:"+reference+"\n"+email);
  await sql(db,`INSERT OR IGNORE INTO crown_live_orders
    (reference,buyer,round_id,slug,votes,amount_minor,created_ms,email_hash,rules_digest,provider,account,merchant,opens_ms,closes_ms)
    SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,r.closes_ms FROM crown_rounds r JOIN crown_entries e ON e.round_id=r.id
    WHERE r.id=? AND e.slug=? AND r.enabled=1 AND r.opens_ms=? AND r.closes_ms=? AND r.opens_ms<=? AND ?<r.closes_ms
    AND e.consent_ms<=? AND e.approved_ms<=? AND e.withdrawn_ms IS NULL AND e.member_id<>?
    AND EXISTS(SELECT 1 FROM crown_direct_entry_consents c WHERE c.round_id=e.round_id AND c.slug=e.slug AND c.rules_digest=?)`,
    reference,buyer,round.id,body.slug,body.votes,amount,now,emailHash,rules.digest,"paystack",config.account,config.merchant,window.opensMs,
    round.id,body.slug,round.opens_ms,round.closes_ms,now,now,now,now,buyer,rules.digest).run();
  const local=await sql(db,`SELECT o.state,o.created_ms FROM crown_live_orders o JOIN crown_rounds r ON r.id=o.round_id
    JOIN crown_entries e ON e.round_id=o.round_id AND e.slug=o.slug
    WHERE o.reference=? AND o.buyer=? AND o.round_id=? AND o.slug=? AND o.votes=? AND o.amount_minor=?
    AND o.email_hash=? AND o.rules_digest=? AND o.provider='paystack' AND o.account=? AND o.merchant=?
    AND o.opens_ms=? AND o.closes_ms=r.closes_ms AND r.enabled=1 AND r.opens_ms<=? AND ?<r.closes_ms
    AND e.consent_ms<=? AND e.approved_ms<=? AND e.withdrawn_ms IS NULL AND e.member_id<>?
    AND EXISTS(SELECT 1 FROM crown_direct_entry_consents c WHERE c.round_id=e.round_id AND c.slug=e.slug AND c.rules_digest=o.rules_digest)`,
    reference,buyer,round.id,body.slug,body.votes,amount,emailHash,rules.digest,config.account,config.merchant,window.opensMs,
    now,now,now,now,buyer).first();
  if(!local||!["created","pending"].includes(local.state))
    throw new ApiError(409,"Checkout unavailable. Check your existing order before paying again.");

  const reservation=await sql(db,`INSERT OR IGNORE INTO crown_direct_checkout(reference,state,created_ms)
    VALUES(?,'initializing',?) RETURNING reference`,reference,now).first();
  if(!reservation){
    const existing=await sql(db,`SELECT state,checkout_url FROM crown_direct_checkout WHERE reference=?`,reference).first();
    if(existing?.state==="ready"&&urlOK(existing.checkout_url))return existing.checkout_url;
    throw new ApiError(409,"Checkout is already being prepared or reviewed. Check your existing order before paying again.");
  }

  let result;
  try{
    result=await initializePaystack(env,{reference,amount,email,callbackUrl:CROWN_ORIGIN+"/crown",
      metadata:{purpose:"crown_votes",round:round.id,adult_confirmed:true,voter_terms:"guest-18-v1"},split:null},fetcher);
    if(result.reference!==reference||!urlOK(result.checkoutUrl))
      throw new ApiError(502,"Unexpected checkout. No votes were added.");
  }catch(error){
    // A timeout may have reached Paystack. Never initialize the same order twice.
    await sql(db,`UPDATE crown_direct_checkout SET state='review' WHERE reference=? AND state='initializing'`,reference).run();
    await sql(db,`UPDATE crown_live_orders SET state='review',review_reason='checkout_initialization_uncertain'
      WHERE reference=? AND state='created'`,reference).run();
    throw error;
  }
  const stored=await sql(db,`UPDATE crown_direct_checkout SET state='ready',checkout_url=? WHERE reference=? AND state='initializing' RETURNING reference`,
    result.checkoutUrl,reference).first();
  if(!stored)throw new ApiError(409,"Checkout unavailable. Check your existing order.");
  await sql(db,`UPDATE crown_live_orders SET state='pending' WHERE reference=? AND state='created'`,reference).run();
  return result.checkoutUrl;
}

async function findOrder(db,identity){
  if(identity.reference&&!referenceOK(identity.reference))return null;
  if(!identity.reference&&!identity.transactionId)return null;
  return sql(db,`SELECT o.*,d.transaction_id FROM crown_live_orders o JOIN crown_direct_checkout d ON d.reference=o.reference
    WHERE (? IS NOT NULL AND o.reference=?) OR (? IS NOT NULL AND d.transaction_id=?)`,
    identity.reference??null,identity.reference??null,identity.transactionId??null,identity.transactionId??null).first();
}
function assertIdentity(order,identity,config){
  if(order.provider!=="paystack"||order.account!==config.account||order.merchant!==config.merchant||
    (identity.reference&&identity.reference!==order.reference)||
    (order.transaction_id&&identity.transactionId&&String(identity.transactionId)!==String(order.transaction_id)))
    throw new ApiError(409,"Unmatched delivery.");
}
async function hold(db,order,reason,now){
  // Hold first, before any later verified capture could count. Keep a permanent incident marker.
  await db.batch([sql(db,`INSERT OR IGNORE INTO crown_direct_payment_holds(reference,reason,received_ms) VALUES(?,?,?)`,order.reference,reason,now),
    sql(db,`UPDATE crown_live_orders SET state='review',review_reason=?,version=version+1
      WHERE reference=? AND state!='refunded' AND (state!='review' OR review_reason<>?)`,
      reason,order.reference,reason)]);
}

// Provider refund API independently corroborates the signed webhook. This path
// only records a FULL processed refund against an already bound capture; it
// never initiates any refund or infers settlement from an event alone.
async function confirmFullRefund({db,config,order,identity,event,env,now,fetcher}){
  if(!order.transaction_id||!identity.transactionId||!paystackCredentials(env)||event?.data?.id==null)return false;
  const refundId=paystackTransactionId(event.data.id);
  let response;
  try{
    response=await fetcher("https://api.paystack.co/refund/"+encodeURIComponent(refundId),{
      method:"GET",redirect:"error",signal:AbortSignal.timeout(8000),
      headers:{authorization:"Bearer "+env.EMORVA_PAYSTACK_SECRET_KEY,"content-type":"application/json"}});
  }catch{throw new ApiError(503,"Refund verification unavailable.");}
  if(!response.ok)throw new ApiError(503,"Refund verification unavailable.");
  let result;try{result=await response.json()}catch{throw new ApiError(409,"Unmatched refund.")}
  const d=result?.data;
  if(result?.status!==true||!d||paystackTransactionId(d.id)!==refundId||
     paystackTransactionId(typeof d.transaction==="object"?d.transaction?.id:d.transaction)!==String(order.transaction_id)||
     String(d.integration)!==config.merchant||d.domain!=="live"||d.currency!=="NGN"||d.status!=="processed")
    throw new ApiError(409,"Unmatched refund.");
  if(d.amount!==order.amount_minor||d.deducted_amount!==order.amount_minor||d.fully_deducted!==true)return false;
  const reversed=Date.parse(d.refunded_at);
  if(!Number.isSafeInteger(reversed)||reversed<order.created_ms||reversed>now)throw new ApiError(409,"Unverified refund time.");
  await sql(db,`UPDATE crown_live_orders SET state='refunded',reversed_ms=?,review_reason=NULL,version=version+1
    WHERE reference=? AND provider_ref=? AND state='review'`,reversed,order.reference,String(order.transaction_id)).run();
  return true;
}

// The dispatcher alone authenticates the original raw Paystack request. This
// internal function only accepts the resulting signed event object. Never mount
// directly as an unauthenticated route.
export async function receiveCrownPaystackEvent({env,event,now=Date.now(),fetcher=fetch}){
  const config=directCrownConfig(env,CROWN_ORIGIN);
  if(!config)return false;
  const identity=paystackEventIdentity(event);
  if(!identity)return false;
  const db=await crownStore(config),order=await findOrder(db,identity);
  if(!order)return false;
  assertIdentity(order,identity,config);
  const type=event?.event;
  if(typeof type==="string"&&(type.startsWith("refund.")||type.startsWith("charge.dispute."))){
    // These events are authenticated independently from any browser. Risk holds are
    // conservative and never regrant votes. Only independent proof of a full
    // processed refund advances to refunded; partial/disputed cases stay held.
    await hold(db,order,"provider_refund_or_dispute",now);
    if(type==="refund.processed")await confirmFullRefund({db,config,order,identity,event,env,now,fetcher});
    return true;
  }
  if(type!=="charge.success")return false;
  if(!identity.reference||identity.reference!==order.reference)
    throw new ApiError(409,"Unmatched delivery.");
  const data=await verifyPaystack(env,order.reference,fetcher);
  return await applyCrownCapture({db,order,identity,data,now});
}

// Both the signed webhook and the buyer-bound recovery independently verify
// the provider before this common capture path; neither trusts browser data.
async function applyCrownCapture({db,order,identity,data,now}){
  const capture=assertPaystackCapture(data,{reference:order.reference,amount:order.amount_minor,
    createdMs:order.created_ms,now,split:null});
  const tx=String(capture.transactionId);
  if((identity.transactionId&&String(identity.transactionId)!==tx)||(order.transaction_id&&String(order.transaction_id)!==tx))
    throw new ApiError(409,"Unmatched delivery.");
  // Separate unique transaction ID prevents the same provider transaction from ever
  // being counted toward two orders. A replay cannot substitute another capture.
  const bound=await sql(db,`UPDATE crown_direct_checkout SET transaction_id=?,fees_minor=?
    WHERE reference=? AND (transaction_id IS NULL OR transaction_id=?) AND (fees_minor IS NULL OR fees_minor=?)
    RETURNING transaction_id`,tx,capture.feesMinor,order.reference,tx,capture.feesMinor).first();
  if(!bound)throw new ApiError(409,"Unmatched delivery.");
  const paid=capture.paidMs,verified=capture.verifiedMs;
  const inTime=`?2>=created_ms AND ?2<=?3 AND opens_ms<=?2 AND ?2<closes_ms AND EXISTS(
     SELECT 1 FROM crown_rounds r JOIN crown_entries e ON e.round_id=r.id
     WHERE r.id=crown_live_orders.round_id AND e.slug=crown_live_orders.slug
     AND e.approved_ms<=?2 AND e.consent_ms<=?2 AND e.withdrawn_ms IS NULL
     AND EXISTS(SELECT 1 FROM crown_direct_entry_consents c WHERE c.round_id=e.round_id AND c.slug=e.slug
       AND c.rules_digest=crown_live_orders.rules_digest AND c.accepted_ms<=?2))`;
  await sql(db,`UPDATE crown_live_orders SET version=version+1,provider_ref=?1,provider_paid_ms=?2,provider_verified_ms=?3,
     paid_ms=CASE WHEN ${inTime} THEN ?2 ELSE NULL END,
     state=CASE WHEN ${inTime} THEN 'success' ELSE 'review' END,
     review_reason=CASE WHEN ${inTime} THEN NULL ELSE 'ineligible_paid_time_or_entry' END
     WHERE reference=?4 AND state IN ('created','pending')
     AND NOT EXISTS(SELECT 1 FROM crown_direct_payment_holds h WHERE h.reference=crown_live_orders.reference)`,
    tx,paid,verified,order.reference).run();
  return true;
}

export async function refreshDirectCrownOrder({env,origin,reference,memberId,guestId,now=Date.now(),fetcher=fetch}){
 const config=directCrownConfig(env,origin);
 if(!config||!paystackCredentials(env)||!referenceOK(reference)||(!memberId&&!/^guest:[a-f0-9]{64}$/.test(guestId||"")))throw new ApiError(403,"Payment receipt unavailable in this browser.");
 const db=await crownStore(config);
 const identity={reference};
 const order=await findOrder(db,identity);
 if(!order||!(order.buyer===memberId||/^guest:[a-f0-9]{64}$/.test(guestId||"")&&order.buyer===guestId))throw new ApiError(404,"Payment receipt unavailable in this browser.");
 assertIdentity(order,identity,config);
 const result=async()=>{const current=await findOrder(db,identity);return {state:current.state,confirmed:current.state==="success"}};
 // Review/refund/dispute and already-confirmed outcomes are never reopened by a browser.
 if(!["pending","created"].includes(order.state))return result();
 if(!await sql(db,"SELECT 1 FROM sqlite_master WHERE type='table' AND name='crown_direct_payment_refreshes'").first())throw new ApiError(503,"Payment verification is temporarily unavailable. Keep your receipt; do not pay again.");
 const claim=await sql(db,`INSERT INTO crown_direct_payment_refreshes(reference,checked_ms) VALUES(?,?)
 ON CONFLICT(reference) DO UPDATE SET checked_ms=excluded.checked_ms WHERE crown_direct_payment_refreshes.checked_ms<=?`,reference,now,now-60000).run();
 if(!claim.meta.changes)return {...await result(),throttled:true};
 const data=await verifyPaystack(env,order.reference,fetcher);
 if(data.status!=="success")return result();
 await applyCrownCapture({db,order,identity,data,now});
 return result();
}
