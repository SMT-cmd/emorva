import assert from "node:assert/strict";
import test from "node:test";
import {person,valid,boot,prepare} from "./helpers/website-fixture.js";
import {createWebsitePaidFlow} from "../functions/_lib/website-paid-flow.js";
import {onRequestPost as botWebhook} from "../functions/api/telegram/webhook.js";
import {readFileSync} from "node:fs";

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

test("bot Available makes a member findable on the website and Pause overrides stale reservations",async t=>{
 const {raw,flow:legacy,env}=boot();
 t.after(()=>raw.close());
 await prepare(raw,legacy);
 raw.exec(readFileSync(new URL("../database/staged/free-availability.sql",import.meta.url),"utf8"));
 assert.equal(raw.prepare("SELECT count(*) n FROM availability_sessions WHERE member_id='tunde' AND state='reserved'").get().n,1);
 Object.assign(env,{FREE_AVAILABILITY_ENABLED:"true",TELEGRAM_BOT_TOKEN:"fixture-bot-token",TELEGRAM_WEBHOOK_SECRET:"fixture-webhook-secret"});
 const calls=[];
 t.mock.method(globalThis,"fetch",async (url,options)=>{
  assert.equal(new URL(url).origin,"https://api.telegram.org");
  calls.push(JSON.parse(options.body));
  return new Response("{}");
 });
 const flow=createWebsitePaidFlow(env);
 const finder=person("ada"),target=person("tunde"),search={state:"Ogun State",intent:"fwb"};
 const media={mediaId:"profile-photo",intent:"fwb"};
 const bot=async(text)=>botWebhook({env,request:new Request("https://emorva.example/api/telegram/webhook",{
  method:"POST",headers:{"content-type":"application/json","X-Telegram-Bot-Api-Secret-Token":"fixture-webhook-secret"},
  body:JSON.stringify({message:{chat:{id:10101,type:"private"},from:{id:10101},text}}),
 })});
 assert.deepEqual(await flow.discover(finder,search),[]);
 const wallets=()=>raw.prepare("SELECT id,balance,reserved FROM wallets ORDER BY id").all();
 const before=wallets();
 const ledgerSize=()=>raw.prepare("SELECT count(*) n FROM ledger_entries").get().n;
 const entries=ledgerSize();
 assert.equal((await bot("/available")).status,200);
 assert.deepEqual(wallets(),before);
 assert.equal(ledgerSize(),entries);
 assert.match(calls.at(-1).text,/Availability stays on.*\/pause/);
 assert.equal(raw.prepare("SELECT count(*) n FROM member_free_availability WHERE member_id='ada'").get().n,0);
 assert.deepEqual((await flow.discover(finder,search)).map(x=>x.id),["tunde"]);
 assert.equal((await flow.previewLocator(finder,media)).key,"private/test-photo");
 assert.equal((await bot("/pause")).status,200);
 assert.equal(raw.prepare("SELECT count(*) n FROM availability_sessions WHERE member_id='tunde' AND state='reserved'").get().n,1);
 assert.deepEqual(await flow.discover(finder,search),[]);
 await assert.rejects(flow.previewLocator(finder,media),valid(404));
 await assert.rejects(flow.request(finder,{recipientId:"tunde",intent:"fwb"}),valid(409));
 assert.equal(raw.prepare("SELECT count(*) n FROM introduction_requests").get().n,0);
 assert.equal((await flow.availability(target,"fwb",true)).available,true);
 assert.deepEqual((await flow.discover(finder,search)).map(x=>x.id),["tunde"]);
 assert.equal((await flow.request(finder,{recipientId:"tunde",intent:"fwb"})).state,"requested");
});
