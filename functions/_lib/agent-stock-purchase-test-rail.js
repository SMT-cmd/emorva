// Synthetic test rail only: no route, environment credentials, provider origin,
// fetch, refunds, user wallet mutation, or production migration. The privileged
// adapters below are supplied and mocked by the calling isolated harness.
import {quotePaystackLocalFee,paymentMatchesPaystackLocalFee} from "./paystack-ngn-fee.js";

const idOk=v=>typeof v==="string"&&/^[A-Za-z0-9_.:-]{1,100}$/.test(v);
const referenceOk=v=>typeof v==="string"&&/^stk-test-[A-Za-z0-9.=\-]{16,70}$/.test(v);
const amountOk=n=>Number.isSafeInteger(n)&&n>=1_000_000&&n<=20_000_000&&n%1_000_000===0;
const timestampOk=n=>Number.isSafeInteger(n)&&n>0&&n<=Number.MAX_SAFE_INTEGER-900_000;
const disabled=()=>new Error("Agent stock test rail unavailable");
const rejected=()=>({state:"rejected"});

export async function createAgentStockPurchaseTestRail({
 db,enabled=false,mode,merchant,founder,referenceFactory,clock,feeConfig,authenticate,lookup
}) {
 if(enabled!==true||mode!=="isolated-synthetic-stock-v1"||!idOk(merchant)||!idOk(founder)||
   typeof db?.prepare!=="function"||[referenceFactory,clock,authenticate,lookup].some(f=>typeof f!=="function"))throw disabled();
 const stmt=(sql,...args)=>db.prepare(sql).bind(...args);
 const scope=()=>stmt("SELECT ID FROM agent_stock_test_scope WHERE id=1 AND mode=?",mode).first();
 if(!(await scope()))throw disabled();
 const current=(agent)=>stmt("SELECT agent_id FROM website_verified_credit_agents WHERE agent_id=?",agent).first();
 const issuer=()=>stmt("SELECT member_id FROM staged_founder_roles WHERE member_id=?",founder).first();

 // actor and customer must come from the trusted application session/server
 // mapping, never a submitted member/agent/customer string. For manual mode,
 // target includes the actual selected agent's server-bound customer code.
 async function quote(actor, baseKobo, target=null) {
   const manual=target!==null, who=manual?target:actor, ref=referenceFactory(), opened=clock();
   if(!idOk(actor?.memberId)||!idOk(who?.memberId)||!idOk(who?.customerCode)||who.memberId===founder||
      (manual&&actor.memberId!==founder)||!amountOk(baseKobo)||!referenceOk(ref)||
      !timestampOk(opened)||!(await scope())||!(await issuer())||!(await current(who.memberId)))throw disabled();
   const p=quotePaystackLocalFee(baseKobo,feeConfig), expiresMs=opened+900_000, units=baseKobo/20;
   await stmt(`INSERT INTO agent_stock_test_quote VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    ref,who.memberId,founder,actor.memberId,merchant,who.customerCode,p.channel,p.currency,p.policy,p.collectionMode,
    manual?"founder_manual":"purchase",baseKobo,p.processingFeeKobo,p.totalKobo,p.initializeKobo,units,opened,expiresMs).run();
   return Object.freeze({reference:ref,units,expiresMs,pricing:p});
 }
 const get=ref=>stmt("SELECT * FROM agent_stock_test_quote WHERE ref=? AND merchant=? AND founder_id=?",ref,merchant,founder).first();
 const getReceipt=ref=>stmt("SELECT * FROM agent_stock_test_receipt WHERE ref=?",ref).first();
 function exact(q,v) {
   return !!v&&v.reference===q.ref&&v.merchant===q.merchant&&v.customerCode===q.customer&&v.purpose==="agent_stock"&&
    Number.isSafeInteger(v.id)&&v.id>0&&v.status==="success"&&timestampOk(v.paidMs)&&v.paidMs>=q.opened_ms&&v.paidMs<=q.expires_ms;
 }
 async function settle(q,proof,kind) {
   const now=clock();
   if(!timestampOk(now)||!(await scope())||!(await issuer())||!(await current(q.agent_id)))return rejected();
   const pricing={totalKobo:q.total_kobo,processingFeeKobo:q.fee_kobo,
    initializeKobo:q.init_kobo,currency:q.currency,channel:q.channel};
   const verified=await lookup({reference:q.ref,merchant,domain:"test"});
   if(!exact(q,verified)||verified.paidMs>now||(proof&&(!exact(q,proof)||proof.id!==verified.id||proof.paidMs!==verified.paidMs))||
    !paymentMatchesPaystackLocalFee(pricing,proof||verified,verified,"test"))return rejected();
   const agrees=prior=>prior&&prior.merchant===merchant&&prior.tx_id===verified.id&&
    prior.paid_ms===verified.paidMs&&prior.actor_id===q.actor_id&&prior.proof_kind===kind;
   const already=await getReceipt(q.ref);
   if(already)return agrees(already)?{state:"already_recorded",units:q.units}:rejected();
   // SQLite publishes the receipt and native lot atomically in one statement.
   // WHERE prevents duplicate BEFORE trigger work; UNIQUE handles cross-quote
   // races. Do not suppress trigger failures or unrelated DB errors.
   const result=await stmt(`INSERT INTO agent_stock_test_receipt
    SELECT ?,?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM agent_stock_test_receipt WHERE ref=? OR (merchant=? AND tx_id=?))
    ON CONFLICT DO NOTHING`,q.ref,merchant,verified.id,verified.paidMs,now,q.actor_id,kind,
    q.ref,merchant,verified.id).run();
   const saved=await getReceipt(q.ref);
   if(!agrees(saved))return rejected();
   return {state:result.meta.changes===1?"recorded":"already_recorded",units:q.units};
 }
 // Signed evidence only identifies a quote. Never award without independent
 // exact merchant/domain-scoped capture lookup.
 async function accept(rawEvent) {
   const proof=await authenticate(rawEvent);
   if(!referenceOk(proof?.reference))return rejected();
   const q=await get(proof.reference);
   return q?.purpose==="purchase"&&exact(q,proof)
    ?settle(q,proof,"test_signed_and_lookup"):rejected();
 }
 // Privileged Founder session plus the existing exact verified reference.
 // No flag, hand-typed amount, fake reference or provider success claim suffices.
 async function confirmManual(actor,reference) {
   if(actor?.memberId!==founder||!referenceOk(reference))return rejected();
   const q=await get(reference);
   return q?.purpose==="founder_manual"?settle(q,null,"test_founder_lookup"):rejected();
 }
 return Object.freeze({quote,accept,confirmManual});
}
