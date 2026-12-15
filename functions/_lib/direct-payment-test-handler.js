// Isolated test entry point. Refuses deployment outside the separately configured test origin.
import {authenticateDirectTestEvent,buildPaystackTestInitialize,decideDirectTestPayment,quoteDirectTest} from "./direct-payment-draft.js";
import {createBoundDirectPaymentMock,useDirectPaymentMock} from "./direct-payment-mock-transport.js";
const valid=x=>typeof x==="string"&&/^[a-zA-Z0-9:_-]{1,100}$/.test(x);
const json=(data,status=200)=>Response.json(data,{status,headers:{"cache-control":"no-store"}});
const rkey=/^EMORVA-TEST-[a-zA-Z0-9]{16,55}$/;
const refundEvents=new Set(["pending","processing","processed","needs-attention","failed"]);
const integrationNumber=value=>{
 const str=typeof value==="number"?String(value):value;
 return typeof str==="string"&&/^[1-9][0-9]{0,14}$/.test(str)?str:null;
};
const refundKobo=value=>{
 const str=typeof value==="number"?String(value):value;
 return typeof str==="string"&&/^[1-9][0-9]{0,14}$/.test(str)?Number(str):null;
};
function ready(req,e) {
  if(e.EMORVA_DIRECT_TEST_ENABLED!=="true"||e.EMORVA_DIRECT_ENV!=="isolated"||!valid(e.EMORVA_DIRECT_TEST_MERCHANT)||!e.DIRECT_TEST_TRANSPORT?.fetch||!e.DB) return false;
  const u=new URL(req.url);
  return u.protocol==="https:" && /^\w[\w-]*\.pages\.dev$/.test(u.hostname) &&
    u.hostname!=="emorva.pages.dev" && e.EMORVA_DIRECT_TEST_ORIGIN===u.origin;
}
const qsql=(db,sql,...args)=>db.prepare(sql).bind(...args);
function member(id,agentId,dest,revision,merchant) {
  return {id,active:true,adultVerified:true,agent:{id:agentId,active:true,verified:true,merchant,mode:"test",subaccountCode:dest,revision}};
}
async function getContext(db,connectionId) {
 const r=await qsql(db,"SELECT * FROM emorva_direct_test_context WHERE id=?",connectionId).first();
 if(!r)return null;
 return { id:r.id,mode:r.mode,state:"accepted",requesterAccepted:true,recipientAccepted:true,blocked:false,expiresAt:r.expiry,
  requester:member(r.payer_id,r.payer_agent,r.payer_dest,r.payer_rev,r.payer_merchant),
  recipient:member(r.peer_id,r.peer_agent,r.peer_dest,r.peer_rev,r.peer_merchant) };
}
async function quoteRecord(db,selector,v) {
 const r=await qsql(db,"SELECT quote_json FROM emorva_direct_test_quotes WHERE "+selector+"=?",v).first();
 return r ? JSON.parse(r.quote_json) : null;
}
const sameQuote=(a,b)=>a.connectionId===b.connectionId && a.payerId===b.payerId &&
 a.otherMemberId===b.otherMemberId && a.merchant===b.merchant && a.amount===b.amount &&
 a.pricingVersion===b.pricingVersion && JSON.stringify(a.feeQuote)===JSON.stringify(b.feeQuote) && JSON.stringify(a.recipients)===JSON.stringify(b.recipients);
const verifiedLookup=async(env,q)=>{
 if(useDirectPaymentMock(env)){
  const t=await createBoundDirectPaymentMock(env,q.merchant);
  const v=await t.verify({reference:q.reference,mode:"test",merchantId:q.merchant});
  return v.status==="observed"?v.data:null;
 }
 const response=await env.DIRECT_TEST_TRANSPORT.fetch(new Request("https://emorva-test-transport.invalid/verify/"+encodeURIComponent(q.reference),{
    headers:{"x-emorva-test-merchant":q.merchant}
 }));
 if(!response.ok) return null;
 return await response.json();
};
function keys(env) {
  try{return JSON.parse(env.EMORVA_DIRECT_TEST_WEBHOOK_KEYS||"[]");}catch{return []}
}
export function makeDirectTestHandler({getMember,now=Date.now,newId=()=>crypto.randomUUID()}) {
 return async function handle(request,env) {
  if(!ready(request,env))return json({error:"Unavailable."},404);
  try {
   const url=new URL(request.url);
   if(request.method==="GET"){
    const ref=url.searchParams.get("preview");
    if(!useDirectPaymentMock(env)||!rkey.test(ref??"")||request.headers.has("authorization"))return json({error:"Unavailable."},404);
    const member=await getMember(request,env);
    const q=member?await quoteRecord(env.DB,"reference",ref):null;
    if(q?.payerId!==member?.id||!q||!await qsql(env.DB,"SELECT 1 FROM emorva_paystack_attempt_history WHERE merchant_id=? AND mode='test' AND reference=? AND state='started'",q.merchant,q.reference).first())
     return json({error:"Unavailable."},404);
    return new Response('<!doctype html><html lang="en"><meta charset="utf-8"><title>Emorva payment preview</title><main><h1>Test payment preview</h1><p>No money was charged. This is an isolated Emorva test, not a Paystack page.</p><a href="/app?view=requests">Return to your requests</a></main></html>',
      {headers:{"content-type":"text/html; charset=utf-8","cache-control":"no-store","referrer-policy":"no-referrer","x-content-type-options":"nosniff",
       "content-security-policy":"default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"}});
   }
   if(request.method!=="POST")return json({error:"Unavailable."},405);
   if(url.searchParams.get("action")==="event"){
    const size=Number(request.headers.get("content-length"));
    if(!Number.isSafeInteger(size)||size<1||size>256*1024)return json({error:"Invalid request."},400);
    const raw=new Uint8Array(await request.arrayBuffer());
    if(raw.length!==size)return json({error:"Invalid request."},400);
    const event=await authenticateDirectTestEvent(raw,request.headers.get("paystack-signature"),keys(env),Math.floor(now()/1000),env.EMORVA_DIRECT_TEST_MERCHANT);
    if(!event)return json({error:"Unverified event."},401);
    const type=typeof event.event==="string"?event.event:"";
    const refund=type.startsWith("refund.");
    const body=event.data;
    // Paystack refund events name the original charge in transaction_reference.
    // refund_reference is optional and belongs to the refund, never the charge.
    const ref=refund?body.transaction_reference:body.reference??body.transaction?.reference;
    let amount=null;
    if(refund){
     const phase=type.slice("refund.".length);
     const integration=integrationNumber(env.EMORVA_DIRECT_TEST_PAYSTACK_INTEGRATION_ID);
     if(!integration||integrationNumber(body.integration)!==integration)return json({error:"Unverified refund scope."},401);
     amount=refundKobo(body.amount);
     if(!refundEvents.has(phase)||body.status!==phase||body.currency!=="NGN"||!amount||typeof ref!=="string"||!rkey.test(ref))
      return json({error:"Invalid refund event."},400);
    }
    if(typeof ref!=="string"||!rkey.test(ref))return json({status:"ignored"});
    const q=await quoteRecord(env.DB,"reference",ref);
    if(!q||q.merchant!==env.EMORVA_DIRECT_TEST_MERCHANT)return json({status:"ignored"});
    const reviewType=refund?"refund":type.startsWith("charge.dispute.")?"dispute":null;
    if(reviewType){
     if(refund&&amount>q.amount)return json({error:"Invalid refund amount."},400);
     // One immutable hold per original payment; duplicates, later statuses and
     // out-of-order delivery cannot clear it. No raw customer payload is stored.
     await qsql(env.DB,"INSERT OR IGNORE INTO emorva_direct_test_review VALUES(?,?,?)",ref,reviewType,now()).run();
     return json({status:"review"});
    }
    if(type!=="charge.success")return json({status:"ignored"});
    const hold=await qsql(env.DB,"SELECT 1 FROM emorva_direct_test_review WHERE reference=?",ref).first();
    if(hold)return json({status:"review"});
    const verify=await verifiedLookup(env,q);
    if(!verify)return json({error:"Verification unavailable."},503);
    const prior=await qsql(env.DB,"SELECT reference,provider_id providerId,connection_id connectionId,state FROM emorva_direct_test_receipt_state WHERE reference=?",ref).first();
    const row=await getContext(env.DB,q.connectionId);
    const outcome=decideDirectTestPayment({quote:q,authenticatedEvent:event,verify,row,priorReceipt:prior,hasReview:false});
    if(outcome.status==="review"){
     await qsql(env.DB,"INSERT OR IGNORE INTO emorva_direct_test_review VALUES(?,?,?)",ref,"guard_changed",now()).run();
    }
    if(outcome.status!=="confirm")return json({status:outcome.status});
    const r=outcome.receipt;
    // D1 rechecks eligibility, immutable destinations, and any dispute at INSERT.
    // The unique merchant/provider ID and connection ID prevent competing receipts atomically.
    try {
     await qsql(env.DB,"INSERT INTO emorva_direct_test_receipts VALUES(?,?,?,?,?,?,?)",r.reference,r.connectionId,r.merchant,r.providerId,r.amount,r.currency,now()).run();
    } catch(error) {
     const saved=await qsql(env.DB,"SELECT provider_id providerId,state FROM emorva_direct_test_receipt_state WHERE reference=?",ref).first();
     if(saved?.providerId===r.providerId && saved.state==="confirmed")return json({status:"replayed"});
     if(/requires review|UNIQUE constraint/i.test(String(error))){
      await qsql(env.DB,"INSERT OR IGNORE INTO emorva_direct_test_review VALUES(?,?,?)",ref,"guard_changed",now()).run();
      return json({status:"review"});
     }
     throw error;
    }
    return json({status:"confirmed_test_only",connectionState:"completed"});
   }
   if(request.headers.has("authorization")||request.headers.get("origin")!==url.origin)
      return json({error:"Sign in on this website."},403);
   const m=await getMember(request,env);
   if(!m)return json({error:"Sign in on this website."},401);
   const raw=await request.text();
   if(raw.length>512)return json({error:"Invalid request."},400);
   const data=JSON.parse(raw);
   if(!valid(data?.connectionId))return json({error:"Choose a connection."},400);
   if(!["quote","begin","capability"].includes(data.action))return json({error:"Unknown action."},400);
   const row=await getContext(env.DB,data.connectionId);
   if(data.action==="capability"){
    if(!useDirectPaymentMock(env)||!row||row.requester.id!==m.id)return json({available:false});
    try{
     const pricing=JSON.parse(env.EMORVA_DIRECT_TEST_PRICING||"null");
     if(!pricing?.fee)return json({available:false});
     quoteDirectTest({row,payerId:m.id,reference:"EMORVA-TEST-"+newId(),merchant:env.EMORVA_DIRECT_TEST_MERCHANT,now:now(),pricing});
     return json({available:true,mode:"test"});
    }catch{return json({available:false});}
   }
   if(!row || row.requester.id!==m.id)return json({error:"Connection unavailable."},404);
   const clock=now();
   const draft=quoteDirectTest({row,payerId:m.id,reference:"EMORVA-TEST-"+newId(),merchant:env.EMORVA_DIRECT_TEST_MERCHANT,
      now:clock,pricing:JSON.parse(env.EMORVA_DIRECT_TEST_PRICING||"null")});
   await qsql(env.DB,"INSERT OR IGNORE INTO emorva_direct_test_quotes VALUES(?,?,?,?)",
      draft.reference,draft.connectionId,draft.merchant,JSON.stringify(draft)).run();
   const quote=await quoteRecord(env.DB,"connection_id",draft.connectionId);
   if(!quote||quote.expiresAt<=clock||!sameQuote(draft,quote))return json({error:"This test quote changed or expired."},409);
   const publicView={status:"quoted_test_only",amount:quote.amount,currency:"NGN",scope:quote.recipients.length===1?"local":"wide",reference:quote.reference,expiresAt:quote.expiresAt,...(quote.feeQuote?{baseKobo:quote.feeQuote.baseKobo,processingFeeKobo:quote.feeQuote.processingFeeKobo,totalKobo:quote.feeQuote.totalKobo}: {})};
   if(data.action==="quote")return json(publicView);
   if(data.reference!==quote.reference)return json({error:"Confirm the saved quote."},409);
   if(await qsql(env.DB,"SELECT 1 FROM emorva_direct_test_review WHERE reference=?",quote.reference).first())
     return json({error:"Payment needs review."},409);
   const alreadyCharged=await qsql(env.DB,"SELECT 1 FROM emorva_direct_test_receipts WHERE reference=?",quote.reference).first();
   if(alreadyCharged)return json({error:"This introduction was already paid."},409);
   const getLock=()=>qsql(env.DB,"SELECT reference FROM emorva_direct_test_locks WHERE connection_id=?",draft.connectionId).first();
   if(!(await getLock())){
    try { await qsql(env.DB,"INSERT OR IGNORE INTO emorva_direct_test_locks VALUES(?,?,?)",quote.connectionId,quote.reference,clock).run(); }
    catch(error) {
     if(/payment rail or review/i.test(String(error)))return json({error:"Another payment option is already in progress."},409);
     throw error;
    }
   }
   if((await getLock())?.reference!==quote.reference)return json({error:"Another payment option is already in progress."},409);
   if(useDirectPaymentMock(env)){
    if(!quote.feeQuote)return json({error:"Test pricing unavailable."},409);
    const t=await createBoundDirectPaymentMock(env,quote.merchant);
    const attempt=await t.initialize({operationId:quote.connectionId,merchantId:quote.merchant,
      mode:"test",reference:quote.reference,email:"test-buyer@example.test",pricing:quote.feeQuote,
      recipients:quote.recipients,platformFeeKobo:quote.platformFeeKobo});
    if(attempt.status!=="ready")return json({error:"Check this test payment before choosing another option."},503);
    // Never release the synthetic Paystack-hosted URL to any browser.
    return json({...publicView,status:"initialized_test_only",
      redirect:"/api/direct-payment-test?preview="+encodeURIComponent(quote.reference)});
   }
   const op=buildPaystackTestInitialize(quote,"test-buyer@example.test");
   // Internal, isolated transport contract only. A real browser/provider URL is never returned.
   // The bound transport must deduplicate stable references. No real Paystack transport is included.
   const initiated=await env.DIRECT_TEST_TRANSPORT.fetch(new Request("https://emorva-test-transport.invalid/initialize",{
    method:"POST",headers:{"content-type":"application/json","x-emorva-test-merchant":quote.merchant},
    body:JSON.stringify(op)
   }));
   if(!initiated.ok)return json({error:"Test payment initialization unavailable."},503);
   const received=await initiated.json();
   if(received?.reference!==quote.reference||received?.domain!=="test")
     return json({error:"Test payment initialization unavailable."},503);
   return json({...publicView,status:"initialized_test_only"});
  } catch {
   return json({error:"Test payment unavailable."},503);
  }
 }
}
