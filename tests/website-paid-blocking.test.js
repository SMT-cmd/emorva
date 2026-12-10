import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import {createWebsitePaidFlow} from "../functions/_lib/website-paid-flow.js";
import {createWebCreditRecovery,websiteBalanceSql} from "../functions/_lib/web-credit-recovery.js";
import {boot,person,prepare,valid} from "./helpers/website-fixture.js";

const ada=person("ada"),tunde=person("tunde"),filters={state:"Ogun State",intent:"fwb"};
async function setup(){
 const ctx=boot();
 try{
  for(const file of ["profile-media-moderation","telegram-media-consent","member-blocking"]){
   ctx.raw.exec(readFileSync(new URL(`../database/staged/${file}.sql`,import.meta.url),"utf8"));
  }
  const env={...ctx.env,MEMBER_BLOCKING_ENABLED:"true"};
  const flow=createWebsitePaidFlow(env);
  await prepare(ctx.raw,flow);
  await flow.availability(ada,"fwb",true);
  ctx.raw.exec("INSERT INTO referral_credit_allocations(id,lot_id,agent_id,recipient_id,sale_reference,units) VALUES('test-credit','lot','agent','ada','TEST-BLOCK',6500)");
  return {...ctx,env,flow};
 }catch(error){ctx.raw.close();throw error;}
}
const addBlock=(raw,by,peer)=>raw.prepare("INSERT INTO member_blocks(blocker_id,blocked_id) VALUES(?,?)").run(by,peer);
const removeBlock=(raw,by,peer)=>raw.prepare("DELETE FROM member_blocks WHERE blocker_id=? AND blocked_id=?").run(by,peer);
const request=(flow)=>flow.request(ada,{recipientId:"tunde",intent:"fwb"});
const createConsents=async(flow,id)=>{
 await flow.contactConsent(ada,id,"+12025550104");
 await flow.contactConsent(tunde,id,"+12025550103");
};

test("blocking in either direction hides discovery, previews and inbox and prevents a new request, quote or debit",async()=>{
 const {raw,flow}=await setup();
 try{
  assert.deepEqual((await flow.discover(ada,filters)).map(x=>x.id),["tunde"]);
  assert.deepEqual((await flow.discover(tunde,filters)).map(x=>x.id),["ada"]);
  assert.equal((await flow.previewLocator(ada,{mediaId:"profile-photo",intent:"fwb"})).key,"private/test-photo");
  const old=await request(flow);
  await flow.decide(tunde,old.id,"accept");
  const quote=await flow.quote(ada,old.id);
  await createConsents(flow,old.id);
  addBlock(raw,"tunde","ada");
  assert.deepEqual(await flow.discover(ada,filters),[]);
  assert.deepEqual(await flow.discover(tunde,filters),[]);
  assert.deepEqual(await flow.inbox(ada),[]);
  assert.deepEqual(await flow.inbox(tunde),[]);
  await assert.rejects(flow.previewLocator(ada,{mediaId:"profile-photo",intent:"fwb"}),valid(404));
  await assert.rejects(request(flow),valid(409));
  await assert.rejects(flow.request(tunde,{recipientId:"ada",intent:"fwb"}),valid(409));
  await assert.rejects(flow.decide(tunde,old.id,"accept"),valid(409));
  await assert.rejects(flow.quote(ada,old.id),valid(409));
  await assert.rejects(flow.settle(ada,{connectionId:old.id,quoteId:quote.quoteId}),valid(409));
  await assert.rejects(flow.contactConsent(ada,old.id,"+12025550104"),valid(409));
  assert.deepEqual(await flow.getContact(ada,old.id),{contact:null});
  assert.deepEqual(await flow.decide(ada,old.id,"cancel"),{state:"cancelled"});
  assert.equal(raw.prepare(websiteBalanceSql).get("ada").balance,6500);
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM staged_website_outbox WHERE connection_id=?").get(old.id).n,0);
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM introduction_contact_consents WHERE introduction_id=? AND withdrawn_at IS NULL").get(old.id).n,0);
  addBlock(raw,"ada","tunde");
  removeBlock(raw,"tunde","ada");
  await assert.rejects(request(flow),valid(409));
  removeBlock(raw,"ada","tunde");
  const next=await request(flow);
  assert.notEqual(next.id,old.id);
  await assert.rejects(flow.settle(ada,{connectionId:old.id,quoteId:quote.quoteId}),valid(409));
  assert.equal(raw.prepare("SELECT count(*) AS n FROM staged_web_connection_spends").get().n,0);
 }finally{raw.close();}
});

test("paid interaction stays closed after unblock but the payer receipt and Finance reconciliation stay intact",async()=>{
 const {raw,env,flow}=await setup();
 try{
  const old=await request(flow);
  await flow.decide(tunde,old.id,"accept");
  await createConsents(flow,old.id);
  const q=await flow.quote(ada,old.id);
  const paid=await flow.settle(ada,{connectionId:old.id,quoteId:q.quoteId});
  assert.deepEqual(await flow.getContact(ada,old.id),{contact:"+12025550103"});
  addBlock(raw,"ada","tunde");
  assert.deepEqual(await flow.getContact(ada,old.id),{contact:null});
  assert.deepEqual(await flow.getContact(tunde,old.id),{contact:null});
  assert.equal(raw.prepare("SELECT state FROM introduction_requests WHERE id=?").get(old.id).state,"completed");
  const receipts=createWebCreditRecovery({...env,OPERATIONS_ROLES_ENABLED:"true"});
  assert.deepEqual(await receipts.status(ada,old.id),{state:"charged",receipt:paid.receipt});
  assert.deepEqual(await receipts.exceptions(person("finance")),[]);
  assert.equal((await flow.settle(ada,{connectionId:old.id,quoteId:q.quoteId})).receipt.id,paid.receipt.id);
  removeBlock(raw,"ada","tunde");
  assert.deepEqual(await flow.inbox(ada),[]);
  await assert.rejects(flow.contactConsent(ada,old.id,"+12025550104"),valid(409));
  await assert.rejects(flow.contactConsent(tunde,old.id,"+12025550103"),valid(409));
  assert.deepEqual(await flow.getContact(ada,old.id),{contact:null});
  await flow.contactConsent(ada,old.id,null); // withdrawal is always supported
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM member_block_closed_interactions WHERE introduction_id=?").get(old.id).n,1);
 }finally{raw.close();}
});

test("a block committed immediately before settlement is authoritative and leaves credits untouched",async()=>{
 const {raw,env,flow}=await setup();
 try{
  const old=await request(flow);
  await flow.decide(tunde,old.id,"accept");
  const q=await flow.quote(ada,old.id);
  const healthy=env.DB;
  const racing={
   prepare:q=>healthy.prepare(q),
   async batch(stmts){addBlock(raw,"ada","tunde");return healthy.batch(stmts);}
  };
  const payment=createWebsitePaidFlow({...env,DB:racing});
  await assert.rejects(payment.settle(ada,{connectionId:old.id,quoteId:q.quoteId}),valid(409));
  assert.equal(raw.prepare(websiteBalanceSql).get("ada").balance,6500);
  assert.equal(raw.prepare("SELECT count(*) AS n FROM staged_web_connection_spends").get().n,0);
 }finally{raw.close();}
});
