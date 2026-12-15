import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {sandboxAction,optedIn} from "../scripts/paystack-emorva-test-harness.mjs";
const sample="rk_test_"+"fake".repeat(8);
const env={EMORVA_PAYSTACK_SANDBOX_OPERATOR_ACK:"EMORVA_TEST_ONLY",EMORVA_PAYSTACK_TEST_MERCHANT_ID:"87654",
 EMORVA_PAYSTACK_TEST_PROJECT:"emorva-paystack-sandbox",EMORVA_PAYSTACK_TEST_REVIEW_REF:"fixture-review",
 EMORVA_PAYSTACK_TEST_KEY:sample,EMORVA_PAYSTACK_TEST_KEY_SHA256:createHash("sha256").update(sample).digest("hex"),
 EMORVA_PAYSTACK_TEST_STATE_FILE:"/tmp/emorva-harness-fixture/emorva-paystack-sandbox.sqlite",
 EMORVA_PAYSTACK_TEST_DASHBOARD_PASS_FEES:"on",EMORVA_PAYSTACK_TEST_BUYER_EMAIL:"nobody@example.test",
 EMORVA_PAYSTACK_TEST_AGENT_A:"ACCT_fixture_".replace("_fixture_","_fixture001"),
 EMORVA_PAYSTACK_TEST_AGENT_B:"ACCT_fixture002"};
const args=kind=>["--run-emorva-sandbox-test",kind,"fixture-04"];
function make(){
 const rows=new Map(),calls=[];
 const history={async claim(input){
  const old=rows.get(input.operationId);
  if(old)return old;
  rows.set(input.operationId,{...input,state:"in_flight"});
  return {...input,state:"claimed"};
 },async recordStarted(input,url){rows.set(input.operationId,{...input,state:"started",url});}};
 const http=async r=>{
  const u=new URL(r.url);
  assert.equal(u.origin,"https://api.paystack.co");assert.equal(r.redirect,"error");
  if(r.method==="GET")return new Response(null,{status:404});
  const b=await r.json();
  calls.push(b);
  return Response.json({status:true,data:{reference:b.reference,authorization_url:"https://checkout.paystack.com/fixture_preview"}});
 };
 return {http,calls,openHistory:()=>({history})};
}
test("harness off unless explicit, rejects live binding and wrong project before opening SQLite/network",async()=>{
 assert.equal(optedIn([],env),false);
 let calls=0;
 const http=async()=>{calls++;throw new Error("external forbidden");};
 const openHistory=()=>{calls++;throw new Error("not configured");};
 for(const v of [{env:{...env,EMORVA_PAYSTACK_TEST_KEY:"rk_live_"+"f".repeat(40)}},{env:{...env,EMORVA_PAYSTACK_TEST_PROJECT:"GetMyResult"}},
  {env:{...env,EMORVA_PAYSTACK_TEST_KEY_SHA256:"0".repeat(64)}},{args:["agent-pack","fixture-04"]}])
  await assert.rejects(sandboxAction({args:args("agent-pack"),env,http,openHistory,...v}));
 assert.equal(calls,0);
});
test("off-path provider mock: local and wide retain exact flat agent shares",async()=>{
 for(const [kind,amount,shares] of [["direct-local",500000,[400000]],["direct-wide",600000,[250000,250000]]]){
  const h=make(),a={args:args(kind),env,http:h.http,openHistory:h.openHistory};
  const r=await sandboxAction(a);
  assert.equal(r.status,"ready");assert.equal(r.baseKobo,amount);
  assert.equal(h.calls[0].amount,amount);
  assert.deepEqual(h.calls[0].split.subaccounts.map(x=>x.share),shares);
  assert.equal((await sandboxAction(a)).replayed,true);
  assert.equal(h.calls.length,1);
 }
});
test("agent stock test ₦10k base is a separate company payment with no split, never double initialized",async()=>{
 const h=make(),a={args:args("agent-pack"),env,http:h.http,openHistory:h.openHistory};
 const r=await sandboxAction(a);
 assert.equal(r.status,"ready");assert.equal(r.canonicalCreditsFixtureOnly,50000);
 assert.equal(h.calls[0].amount,1000000);
 assert.equal(Object.hasOwn(h.calls[0],"split"),false);
 assert.equal(Object.hasOwn(h.calls[0],"subaccount"),false);
 assert.equal((await sandboxAction(a)).replayed,true);
 assert.equal(h.calls.length,1);
 assert.equal((await sandboxAction({...a,args:args("verify")})).status,"not_found");
});

test("approved existing test-wallet capture uses GET only, never opening history, and returns redacted evidence",async()=>{
 const reference="wf-test-wallet-fixture-000001",customerCode="CUS_fixture001";
 const walletArgs=["--run-emorva-sandbox-test","verify-wallet-topup",reference];
 const isolated={...env,EMORVA_PAYSTACK_TEST_APPROVED_WALLET_REFERENCE:reference,
  EMORVA_PAYSTACK_TEST_WALLET_CUSTOMER_CODE:customerCode,EMORVA_PAYSTACK_TEST_STATE_FILE:undefined};
 const exact={id:701,reference,domain:"test",status:"success",currency:"NGN",channel:"bank_transfer",
  amount:517767,requested_amount:500000,fees:17767,split:{},subaccount:{},
  customer:{customer_code:customerCode,email:"nobody@example.test",phone:"synthetic-ignored"}};
 let fetches=0;
 const pending=new Response(null,{status:404});
 const verify=(payload={})=>async request=>{
  fetches++;
  assert.equal(request.method,"GET");
  assert.equal(request.url,"https://api.paystack.co/transaction/verify/"+reference);
  assert.equal(request.redirect,"error");
  return payload===pending?pending:Response.json({status:true,data:{...exact,...payload}});
 };
 const call=(http,overrides={})=>sandboxAction({args:walletArgs,env:isolated,http,
  openHistory:()=>{throw Error("wallet Verify must not open history");},...overrides});
 await assert.rejects(call(verify(),{env:{...isolated,EMORVA_PAYSTACK_TEST_APPROVED_WALLET_REFERENCE:"wf-test-other-fixture-000001"}}),/wallet_reference_not_approved/);
 assert.equal(fetches,0);
 assert.deepEqual(await call(verify()),{status:"wallet_test_capture_observed",mode:"test",reference,providerId:701,
  currency:"NGN",channel:"bank_transfer",principalKobo:500000,processingFeeKobo:17767,grossKobo:517767,
  requestedKobo:500000,noSplitObserved:true,settlementProven:false,ledgerChanged:false});
 assert.equal((await call(verify({status:"pending"}))).status,"capture_unconfirmed");
 assert.equal((await call(verify(pending))).status,"not_found");
 for(const mismatch of [{domain:"live"},{customer:{customer_code:"CUS_changed001",email:"nobody@example.test"}},
  {customer:{customer_code:customerCode,email:"other@example.test"}},{amount:517766},{requested_amount:517767},
  {fees:17766},{split:{shares:[]}},{subaccount:{id:21}},{channel:"card"},{split:undefined},{split_code:"SPL_other"}])
  await assert.rejects(call(verify(mismatch)),/paystack_(verification|wallet_capture)_mismatch/);
 assert.equal((await call(verify({requested_amount:517767}),{env:{...isolated,EMORVA_PAYSTACK_TEST_DASHBOARD_PASS_FEES:"off"}})).status,
  "wallet_test_capture_observed");
});
