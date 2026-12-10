import assert from "node:assert/strict";
import test from "node:test";
import {person,valid,boot,prepare} from "./helpers/website-fixture.js";

test("full test journey: linked Telegram, approved preview, Ogun discovery, mutual interest, agent credits, once-only payment, bilateral contact consent",async()=>{
 const {raw,flow}=boot();
 try{
  await prepare(raw,flow);
  assert.deepEqual(await flow.discover(person("ada"),{state:"Ogun State",intent:"fwb"}),[{id:"tunde",name:"Tunde",age:27,region:"Ogun State",previewId:"profile-photo",mediaType:"photo"}]);
  assert.equal((await flow.discover(person("ada"),{state:"Lagos",intent:"fwb"})).length,0);
  assert.equal(raw.prepare("SELECT COUNT(*) c FROM introduction_requests").get().c,0);
  assert.equal((await flow.previewLocator(person("ada"),{mediaId:"profile-photo",intent:"fwb"})).key,"private/test-photo");
  const r=await flow.request(person("ada"),{recipientId:"tunde",intent:"fwb"});
  assert.deepEqual(await flow.request(person("ada"),{recipientId:"tunde",intent:"fwb"}),r);
  assert.equal(raw.prepare("SELECT COUNT(*) c FROM staged_website_outbox WHERE kind='request'").get().c,1);
  assert.equal((await flow.inbox(person("tunde")))[0].direction,"received");
  await assert.rejects(flow.quote(person("ada"),r.id),valid(409));
  await assert.rejects(flow.decide(person("ada"),r.id,"accept"),valid(403));
  assert.deepEqual(await flow.decide(person("tunde"),r.id,"accept"),{state:"pending_payment"});
  await flow.contactConsent(person("tunde"),r.id,"+12025550103");
  await flow.contactConsent(person("ada"),r.id,"+12025550104");
  assert.deepEqual(await flow.getContact(person("ada"),r.id),{contact:null});
  const quote=await flow.quote(person("ada"),r.id);
  assert.equal(quote.shortfall,5000);
  await assert.rejects(flow.settle(person("ada"),{connectionId:r.id,quoteId:quote.quoteId}),valid(402));
  raw.exec("INSERT INTO referral_credit_allocations(id,lot_id,agent_id,recipient_id,sale_reference,units) VALUES ('alloc','lot','agent','ada','TEST-SALE-17',6500)");
  const command={connectionId:r.id,quoteId:quote.quoteId};
  await assert.rejects(flow.settle({memberId:"ada",channel:"telegram"},command),valid(401));
  const confirmed=await flow.settle(person("ada"),command);
  assert.equal(confirmed.state,"completed");
  assert.equal(confirmed.receipt.units,5000);
  assert.equal((await flow.settle(person("ada"),command)).replayed,true);
  assert.equal(raw.prepare("SELECT COUNT(*) c FROM staged_web_connection_spends").get().c,1);
  assert.deepEqual(await flow.getContact(person("ada"),r.id),{contact:"+12025550103"});
  await assert.rejects(flow.getContact(person("outsider"),r.id),valid(404));
  await flow.contactConsent(person("tunde"),r.id,null);
  assert.deepEqual(await flow.getContact(person("ada"),r.id),{contact:null});
 }finally{raw.close();}
});
test("availability withdrawal, failed age assurance, and expired requests stop future processing",async()=>{
 const {raw,flow}=boot();
 try{
  await prepare(raw,flow);
  await flow.availability(person("tunde"),"fwb",false);
  await assert.rejects(flow.previewLocator(person("ada"),{mediaId:"profile-photo",intent:"fwb"}),valid(404));
  await assert.rejects(flow.request(person("ada"),{recipientId:"tunde",intent:"fwb"}),valid(409));
  await flow.availability(person("tunde"),"fwb",true);
  const request=await flow.request(person("ada"),{recipientId:"tunde",intent:"fwb"});
  raw.exec("UPDATE introduction_requests SET expires_at='2000-01-01'");
  await assert.rejects(flow.decide(person("tunde"),request.id,"accept"),valid(409));
  raw.exec("UPDATE members SET adult_assurance_status='failed' WHERE id='ada'");
  await assert.rejects(flow.discover(person("ada"),{state:"Ogun",intent:"fwb"}),valid(403));
 }finally{raw.close();}
});
