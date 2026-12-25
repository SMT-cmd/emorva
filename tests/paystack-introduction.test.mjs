import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {boot} from "./helpers/website-fixture.js";
import {createPaystackIntroduction} from "../functions/_lib/paystack-introduction.js";
import {confirmIntroExchange} from "../functions/_lib/intro-exchange.js";
import {createIntroductionContacts} from "../functions/_lib/introduction-contacts.js";
const id="e9809079-2bf3-40db-98d5-7876a245244f",price="a8cdb93c-bddb-4e83-aa6e-a3fe79efbd66";
const apiKey="rk_live_fixture_000000000000000000000000";
async function setup(t,{same=false,refund=false}={}){
 const {raw,env}=boot();t.after(()=>raw.close());
 for(const file of ["website-intro-exchange","website-introduction-contacts","website-cash-pricing","website-build-wave-introductions","website-paystack-introductions","email-web-session","founder-signin","website-founder-direct-connections"])
  raw.exec(readFileSync(new URL("../database/staged/"+file+".sql",import.meta.url),"utf8"));
 Object.assign(env,{MEMBER_BLOCKING_GUARDS_REQUIRED:"true",WEBSITE_CONNECTIONS_ENABLED:"true",WEBSITE_INTRO_EXCHANGE_ENABLED:"true",
 WEBSITE_INTRODUCTION_CONTACTS_V1_ENABLED:"true",EMORVA_DIRECT_CONNECTIONS_ENABLED:"true",EMORVA_DIRECT_FOUNDER_SCHEMA:"ready",
 EMORVA_PAYSTACK_INTRO_SCHEMA:"ready",EMORVA_PAYSTACK_INTRO_COLLECTION:"approved",EMORVA_PAYSTACK_INTRO_SPLIT:"approved",EMORVA_PAYSTACK_ENABLED:"approved",
 EMORVA_PAYSTACK_MERCHANT_ID:"2159180",EMORVA_PAYSTACK_SECRET_KEY:apiKey,EMORVA_PAYSTACK_WEBHOOK_SECRET:"whsec_fixture_000000000000000000000000",
 EMORVA_BW_INTRO_APPROVED_PRICE_VERSION:price,
 EMORVA_PAYSTACK_LEGACY_AGENT_MAP:"approved",
 EMORVA_PAYSTACK_AGENT_SUBACCOUNTS_JSON:JSON.stringify([{agentId:"agent-a",subaccount:"ACCT_fixtureA"},{agentId:"agent-b",subaccount:"ACCT_fixtureB"}])});
 raw.exec(`INSERT INTO members(id,telegram_user_id,status,adult_assurance_status)
 VALUES('finder','10101','active','passed'),('peer','10102','active','passed'),('staff-founder','10105','active','passed'),('agent-a','10106','active','passed'),('agent-b','10107','active','passed');
 INSERT INTO member_profiles(member_id,public_name) VALUES('finder','Fixture Finder'),('peer','Fixture Peer');
 INSERT INTO staged_founder_roles(member_id) VALUES('staff-founder');
 INSERT INTO staged_agent_applications(member_id,display_name) VALUES('agent-a','Fixture Agent A'),('agent-b','Fixture Agent B');
 UPDATE staged_agent_applications SET state='approved',decided_by='staff-founder',decided_at=datetime('now'),referral_code='fixture-referral-agent-a' WHERE member_id='agent-a';
 UPDATE staged_agent_applications SET state='approved',decided_by='staff-founder',decided_at=datetime('now'),referral_code='fixture-referral-agent-b' WHERE member_id='agent-b';
 INSERT INTO referral_credit_members(member_id,agent_id) VALUES('finder','agent-a'),('peer','${same?"agent-a":"agent-b"}');`);
 raw.prepare("INSERT INTO staged_intro_cash_pricing_versions(id,created_by,intents_json,same_total_minor,same_agent_minor,cross_total_minor,cross_requester_minor,cross_recipient_minor) VALUES(?,'staff-founder','[\"friends\"]',500000,400000,700000,250000,250000)").run(price);
 raw.prepare("INSERT INTO introduction_requests(id,requester_id,recipient_id,intent_id,state,requester_approved_at,recipient_approved_at,expires_at) VALUES(?,'finder','peer','friends','requested',datetime('now'),datetime('now'),datetime('now','+20 minutes'))").run(id);
 raw.prepare("INSERT INTO staged_website_connections(id) VALUES(?)").run(id);
 raw.prepare("INSERT INTO staged_intro_exchanges(connection_id) VALUES(?)").run(id);
 raw.prepare("UPDATE introduction_requests SET state='both_accepted' WHERE id=?").run(id);
 await confirmIntroExchange(env.DB,id,"finder");await confirmIntroExchange(env.DB,id,"peer");
 const contacts=createIntroductionContacts(env);await contacts.set("finder",id,true,{telegram:"FixtureFinder"});await contacts.set("peer",id,true,{telegram:"FixturePeer"});
 const order=()=>raw.prepare("SELECT * FROM staged_intro_paystack_orders WHERE connection_id=?").get(id);
 let payload,initializations=0,failInit=false,override={};
 const handler=createPaystackIntroduction(env,async(url,o)=>{
  assert.equal(new URL(url).origin,"https://api.paystack.co");
  const p=new URL(url).pathname;
  if(p.startsWith("/subaccount/"))return Response.json({status:true,data:{subaccount_code:p.split("/").at(-1),domain:"live",integration:2159180,active:true,is_verified:true,currency:"NGN"}});
  if(p==="/transaction/initialize"){
   initializations++;payload=JSON.parse(o.body);
   assert.equal(payload.reference,order().reference);assert.equal(payload.amount,same?500000:700000);
   if(failInit)throw Error("synthetic network timeout");
   return Response.json({status:true,data:{reference:order().reference,authorization_url:"https://checkout.paystack.com/fixture12345"}});
  }
  if(p.startsWith("/transaction/verify/"))return Response.json({status:true,data:{domain:"live",status:"success",currency:"NGN",id:123456,reference:order().reference,amount:order().amount_minor,paid_at:new Date(order().created_ms+1).toISOString(),fees:10000,split:payload?.split,...override}});
  throw Error("unexpected provider call");
 });
 const open=(arg={})=>handler.checkout("finder",{id,confirmed:true,email:"fixture@example.invalid",amountMinor:same?500000:700000,...arg});
 return {raw,env,handler,contacts,order,open,getPayload:()=>payload,getInitializations:()=>initializations,failInit:()=>{failInit=true;},override:x=>{override=x;}};
}
test("two verified agents exact flat split and idempotent captured release",async t=>{
 const f=await setup(t);
 assert.equal((await f.handler.quote("finder",id)).amountMinor,700000);
 assert.equal((await f.handler.quote("peer",id)).amountMinor,null);
 await assert.rejects(f.open({amountMinor:1}));
 const r=await f.open();assert.equal(r.checkoutUrl,"https://checkout.paystack.com/fixture12345");
 assert.equal(f.order().state,"pending");assert.equal(f.getPayload().split.bearer_type,"account");
 assert.deepEqual(f.getPayload().split.subaccounts,[{subaccount:"ACCT_fixtureA",share:250000},{subaccount:"ACCT_fixtureB",share:250000}]);
 await f.open();assert.equal(f.getInitializations(),1);
 // A previously reserved credit quote must not debit in parallel.
 f.raw.prepare("INSERT INTO staged_web_connection_quotes(id,connection_id,payer_id,required_units,expires_at) VALUES('old-quote',?,'finder',500,datetime('now','+10 minutes'))").run(id);
 assert.throws(()=>f.raw.prepare("INSERT INTO staged_web_connection_spends(id,quote_id,connection_id,payer_id,units) VALUES('old-spend','old-quote',?,'finder',500)").run(id));
 await new Promise(r=>setTimeout(r,5));
 assert.equal((await f.handler.refresh("finder",id)).state,"success");
 assert.equal(f.order().provider_transaction_id,"123456");assert.ok(f.order().released_at);
 const at=f.order().released_at;await f.handler.refresh("finder",id);assert.equal(f.order().released_at,at);
 assert.equal(f.raw.prepare("SELECT state FROM introduction_requests WHERE id=?").get(id).state,"completed");
 assert.deepEqual((await f.contacts.get("finder",id)).peer,{telegram:"FixturePeer"});
 await f.handler.receive({event:"charge.dispute.create",data:{transaction:{reference:f.order().reference,id:123456}}});
 assert.equal(f.order().state,"review");
 assert.equal((await f.contacts.get("finder",id)).available,false);
 assert.equal(f.raw.prepare("SELECT count(*) n FROM staged_intro_contact_bundles").get().n,0);
});
test("same agent single allocation; wrong provider amount or consent withdrawal held",async t=>{
 const f=await setup(t,{same:true});await f.open();
 assert.deepEqual(f.getPayload().split.subaccounts,[{subaccount:"ACCT_fixtureA",share:400000}]);
 f.override({amount:1});await assert.rejects(f.handler.refresh("finder",id));
 assert.equal(f.order().state,"review");assert.equal(f.order().released_at,null);
});
test("unknown initialization never starts a second charge",async t=>{
 const f=await setup(t);f.failInit();await assert.rejects(f.open());
 assert.equal(f.order().state,"initializing");await assert.rejects(f.open());assert.equal(f.getInitializations(),1);
});

test("contact withdrawal makes late capture review only, and checkout flag off still verifies",async t=>{
 const f=await setup(t);await f.open();await f.contacts.set("peer",id,false,null);
 assert.equal(f.order().invalidated,1);f.env.EMORVA_PAYSTACK_ENABLED="off";
 await new Promise(r=>setTimeout(r,5));assert.equal((await f.handler.refresh("finder",id)).state,"review");
 assert.equal(f.order().released_at,null);assert.equal(f.raw.prepare("SELECT state FROM introduction_requests WHERE id=?").get(id).state,"pending_payment");
});
test("agent private consent, exact independently matched bank, immutable founder binding, revocation blocks future checkout",async t=>{
 const f=await setup(t);
 f.raw.exec(readFileSync(new URL("../database/staged/website-paystack-agent-bindings.sql",import.meta.url),"utf8"));
 f.env.EMORVA_PAYSTACK_AGENT_BINDINGS_SCHEMA="ready";
 const {agentBindingService}=await import("../functions/_lib/paystack-agent-bindings.js");
 let mismatch=true;
 const service=agentBindingService(f.env,async url=>Response.json({status:true,data:{subaccount_code:new URL(url).pathname.split("/").at(-1),domain:"live",integration:2159180,active:true,is_verified:true,currency:"NGN",account_name:"Fixture Agent A",settlement_bank:mismatch?"Wrong Bank":"Fixture Bank",account_number:"0000001234"}}));
 const details={beneficiaryName:"Fixture Agent A",bankName:"Fixture Bank",lastFour:"1234",consent:true};
 await assert.rejects(service.request("finder",details));
 await assert.rejects(service.request("agent-a",{...details,consent:false}));
 const requested=await service.request("agent-a",details);
 assert.equal(requested.subaccount,null);
 assert.equal((await f.handler.quote("finder",id)).amountMinor,null); // no fallback
 const data={requestId:requested.id,subaccount:"ACCT_fixtureA",approvalReference:"fixture-case",reviewed:true};
 await assert.rejects(service.bind("staff-founder",data));mismatch=false;
 await assert.rejects(service.bind("staff-founder",{...data,reviewed:false}));
 const bound=await service.bind("staff-founder",data);
 assert.equal(bound.subaccount,"ACCT_fixtureA");
 assert.equal(f.raw.prepare("SELECT count(*) n FROM staged_paystack_agent_verified").get().n,1);
 assert.throws(()=>f.raw.prepare("UPDATE staged_paystack_agent_bindings SET subaccount='ACCT_wrong'").run());
 assert.equal((await service.queue()).length,1);
 await service.withdraw("agent-a");
 assert.equal(f.raw.prepare("SELECT count(*) n FROM staged_paystack_agent_verified").get().n,0);
 assert.equal((await f.handler.quote("finder",id)).amountMinor,null);
 assert.ok(f.raw.prepare("SELECT revoked_at FROM staged_paystack_agent_bindings").get().revoked_at);
});
