import assert from "node:assert/strict";
import test from "node:test";
import {createWebCreditRecovery,websiteBalanceSql} from "../functions/_lib/web-credit-recovery.js";
import {createWebsitePaidFlow} from "../functions/_lib/website-paid-flow.js";
import {boot,person,prepare,valid} from "./helpers/website-fixture.js";

const website=person("ada");
const founder=person("founder");
const finance=person("finance");
const recipient=person("tunde");
async function setup(){
 const ctx=boot();
 await prepare(ctx.raw,ctx.flow);
 const request=await ctx.flow.request(website,{recipientId:"tunde",intent:"fwb"});
 await ctx.flow.decide(recipient,request.id,"accept");
 ctx.raw.exec("INSERT INTO referral_credit_allocations(id,lot_id,agent_id,recipient_id,sale_reference,units) VALUES ('allocation','lot','agent','ada','TEST-005',6500)");
 const quote=await ctx.flow.quote(website,request.id);
 return {...ctx,request,charge:{connectionId:request.id,quoteId:quote.quoteId},status:createWebCreditRecovery(ctx.env)};
}

test("an ambiguous website charge has a payer-only canonical receipt and never repeats the debit",async()=>{
 const {raw,env,request,charge,status}=await setup();
 try{
  assert.deepEqual(await status.status(website,request.id),{state:"not_charged",receipt:null});
  await assert.rejects(status.status(recipient,request.id),valid(404));
  await assert.rejects(status.status({channel:"telegram",memberId:"ada"},request.id),valid(401));
  // Simulate a lost service response after SQLite commits, including failure of the immediate readback.
  const healthy=env.DB;
  let disconnected=false;
  const flaky={prepare(sql){if(disconnected)throw new Error("readback unavailable");return healthy.prepare(sql)},async batch(s){await healthy.batch(s);disconnected=true;throw new Error("response lost");}};
  await assert.rejects(createWebsitePaidFlow({...env,DB:flaky}).settle(website,charge),/readback unavailable/);
  const actual=await status.status(website,request.id);
  assert.equal(actual.state,"charged");
  assert.equal(actual.receipt.units,5000);
  assert.ok(actual.receipt.chargedAt);
  assert.equal((await createWebsitePaidFlow(env).settle(website,charge)).receipt.id,actual.receipt.id);
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM staged_web_connection_spends").get().count,1);
  assert.equal(raw.prepare(websiteBalanceSql).get("ada").balance,1500);
 }finally{raw.close()}
});

test("only a reviewed Finance reversal restores the exact credits once, blocks contact and permits a separate charge",async()=>{
 const {raw,env,flow,request,charge,status}=await setup();
 try{
  await flow.contactConsent(website,request.id,"+12025550104");
  await flow.contactConsent(recipient,request.id,"+12025550103");
  const paid=await flow.settle(website,charge);
  assert.deepEqual(await flow.getContact(website,request.id),{contact:"+12025550103"});
  const reverse={spendId:paid.receipt.id,caseRef:"CASE-001",reason:"verified_error"};
  await assert.rejects(status.reverse(founder,reverse),valid(503));
  const trusted=createWebCreditRecovery({...env,WEBSITE_CREDIT_REVERSALS_ENABLED:"true",OPERATIONS_ROLES_ENABLED:"true"});
  await assert.rejects(trusted.reverse(recipient,reverse),valid(403));
  await assert.rejects(trusted.reverse(founder,reverse),valid(403));
  await assert.rejects(trusted.reverse({memberId:"finance",channel:"telegram"},reverse),valid(401));
  await assert.rejects(trusted.reverse(finance,{...reverse,reason:"free_text_is_not_a_reason"}),valid(400));
  const result=await trusted.reverse(finance,reverse);
  assert.equal(result.reversal.units,5000);
  assert.equal(result.replayed,false);
  assert.equal((await trusted.reverse(finance,reverse)).replayed,true);
  await assert.rejects(trusted.reverse(finance,{...reverse,caseRef:"CASE-002"}),valid(409));
  assert.equal(raw.prepare("SELECT reviewed_by FROM staged_web_credit_reversals").get().reviewed_by,"finance");
  assert.throws(()=>raw.exec("DELETE FROM staged_web_credit_reversals"),/append-only/);
  assert.throws(()=>raw.exec("UPDATE staged_web_credit_reversals SET reason='support_dispute'"),/append-only/);
  assert.equal(raw.prepare(websiteBalanceSql).get("ada").balance,6500);
  assert.equal((await status.status(website,request.id)).state,"credits_restored");
  assert.equal((await flow.settle(website,charge)).state,"credits_restored");
  assert.deepEqual(await flow.getContact(website,request.id),{contact:null});
  assert.deepEqual(await flow.getContact(recipient,request.id),{contact:null});
  await assert.rejects(flow.contactConsent(website,request.id,"+12025550104"),valid(409));
  const next=await flow.request(website,{recipientId:"tunde",intent:"fwb"});
  assert.notEqual(next.id,request.id);
  await flow.decide(recipient,next.id,"accept");
  const quote=await flow.quote(website,next.id);
  assert.equal(quote.balance,6500);
  const paidAgain=await flow.settle(website,{connectionId:next.id,quoteId:quote.quoteId});
  await assert.rejects(trusted.reverse(finance,{...reverse,spendId:paidAgain.receipt.id}),valid(409));
  assert.equal(raw.prepare(websiteBalanceSql).get("ada").balance,1500);
  assert.deepEqual(await trusted.exceptions(finance),[]);
 }finally{raw.close()}
});

test("reconciliation identifies inconsistent state without changing customer balances",async()=>{
 const {raw,env,request,status}=await setup();
 const ops=createWebCreditRecovery({...env,OPERATIONS_ROLES_ENABLED:"true"});
 try{
  await assert.rejects(ops.exceptions(website),valid(403));
  // Simulate a legacy/manual state drift; it must not be treated as confirmed payment.
  raw.prepare("UPDATE introduction_requests SET state='completed' WHERE id=?").run(request.id);
  assert.deepEqual(await status.status(website,request.id),{state:"needs_review",receipt:null});
  assert.deepEqual(await ops.exceptions(finance),[{connectionId:request.id,issue:"missing_charge"}]);
  assert.equal(raw.prepare(websiteBalanceSql).get("ada").balance,6500);
 }finally{raw.close()}
});

test("parallel retries of the same reviewed reversal produce one immutable credit entry",async()=>{
 const {raw,env,flow,charge}=await setup();
 try{
  const paid=await flow.settle(website,charge);
  const trusted=createWebCreditRecovery({...env,WEBSITE_CREDIT_REVERSALS_ENABLED:"true",OPERATIONS_ROLES_ENABLED:"true"});
  const decision={spendId:paid.receipt.id,caseRef:"CASE-PARALLEL",reason:"verified_error"};
  const outcomes=await Promise.all([trusted.reverse(finance,decision),trusted.reverse(finance,decision)]);
  assert.equal(outcomes[0].reversal.id,outcomes[1].reversal.id);
  assert.equal(outcomes.filter(o=>o.replayed===false).length,1);
  assert.equal(raw.prepare("SELECT count(*) AS count FROM staged_web_credit_reversals").get().count,1);
  assert.equal(raw.prepare(websiteBalanceSql).get("ada").balance,6500);
 }finally{raw.close()}
});
