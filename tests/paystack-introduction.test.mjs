import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {boot} from "./helpers/website-fixture.js";
import {createPaystackIntroduction,manualIntroAvailable} from "../functions/_lib/paystack-introduction.js";
import {confirmIntroExchange} from "../functions/_lib/intro-exchange.js";
import {createIntroductionContacts} from "../functions/_lib/introduction-contacts.js";
const id="e9809079-2bf3-40db-98d5-7876a245244f",price="a8cdb93c-bddb-4e83-aa6e-a3fe79efbd66";
const apiKey="rk_live_fixture_000000000000000000000000";
async function setup(t,{same=false,refund=false,recruiter=false,manual=false}={}){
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
 raw.prepare(`INSERT INTO staged_intro_cash_pricing_versions(id,created_by,intents_json,same_total_minor,same_agent_minor,cross_total_minor,cross_requester_minor,cross_recipient_minor) VALUES(?,'staff-founder','[\"friends\"]',500000,${manual?450000:400000},700000,${manual?315000:250000},${manual?315000:250000})`).run(price);
 raw.prepare("INSERT INTO introduction_requests(id,requester_id,recipient_id,intent_id,state,requester_approved_at,recipient_approved_at,expires_at) VALUES(?,'finder','peer','friends','requested',datetime('now'),datetime('now'),datetime('now','+20 minutes'))").run(id);
 raw.prepare("INSERT INTO staged_website_connections(id) VALUES(?)").run(id);
 raw.prepare("INSERT INTO staged_intro_exchanges(connection_id) VALUES(?)").run(id);
 raw.prepare("UPDATE introduction_requests SET state='both_accepted' WHERE id=?").run(id);
 await confirmIntroExchange(env.DB,id,"finder");await confirmIntroExchange(env.DB,id,"peer");
 let contacts=createIntroductionContacts(env);await contacts.set("finder",id,true,{telegram:"FixtureFinder"});await contacts.set("peer",id,true,{telegram:"FixturePeer"});
 const order=()=>raw.prepare("SELECT * FROM "+(manual?"staged_intro_manual_orders":"staged_intro_paystack_orders")+" WHERE connection_id=?").get(id);
 if(recruiter){
  for(const n of ["website-paystack-agent-bindings","website-agent-payout-recruitment","website-paystack-recruiter-split"])raw.exec(readFileSync(new URL("../database/staged/"+n+".sql",import.meta.url),"utf8"));
  Object.assign(env,{EMORVA_PAYSTACK_AGENT_BINDINGS_SCHEMA:"ready",EMORVA_AGENT_PAYOUT_RECRUITER_SCHEMA:"ready"});
  raw.exec("UPDATE members SET status='pending',adult_assurance_status='unverified' WHERE id IN ('agent-a','agent-b')");
 }
 if(manual){
 for(const n of ["website-agent-network-scope","website-paystack-manual-introductions"])raw.exec(readFileSync(new URL("../database/staged/"+n+".sql",import.meta.url),"utf8"));
 Object.assign(env,{EMORVA_PAYSTACK_INTRO_MANUAL_SCHEMA:"ready",EMORVA_PAYSTACK_INTRO_MANUAL_COLLECTION:"approved",EMORVA_PAYSTACK_INTRO_MANUAL_OWNER_APPROVAL:"approved",EMORVA_PAYSTACK_INTRO_MANUAL_PROVIDER_APPROVAL:"approved"});contacts=createIntroductionContacts(env);
 }
 let payload,initializations=0,failInit=false,override={};
 const handler=createPaystackIntroduction(env,async(url,o)=>{
  assert.equal(new URL(url).origin,"https://api.paystack.co");
  const p=new URL(url).pathname;
  if(p.startsWith("/subaccount/"))return Response.json({status:true,data:{subaccount_code:p.split("/").at(-1),domain:"live",integration:2159180,active:true,is_verified:true,currency:"NGN",...(recruiter?{account_name:p.endsWith("fixtureA")?"Fixture Agent A":"Fixture Agent B",settlement_bank:"Fixture Bank",account_number:p.endsWith("fixtureA")?"0000001234":"0000005678"}:{})}});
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

test("approved pending recruiter can self-provision a candidate; verified KYC binding is separate and retries cannot duplicate",async t=>{
 const f=await setup(t);
 for(const n of ["website-paystack-agent-bindings","website-agent-payout-recruitment"])f.raw.exec(readFileSync(new URL("../database/staged/"+n+".sql",import.meta.url),"utf8"));
 Object.assign(f.env,{EMORVA_PAYSTACK_AGENT_BINDINGS_SCHEMA:"ready",EMORVA_AGENT_PAYOUT_RECRUITER_SCHEMA:"ready",EMORVA_AGENT_PAYOUT_PROVISIONING:"approved"});
 f.raw.exec("UPDATE members SET status='pending',adult_assurance_status='unverified' WHERE id='agent-a'");
 const {agentBindingService}=await import("../functions/_lib/paystack-agent-bindings.js");
 let creates=0;
 const service=agentBindingService(f.env,async(url,options)=>{
  const p=new URL(url);
  if(p.pathname==="/bank")return Response.json({status:true,data:[{code:"999",name:"Fixture Bank",active:true}]});
  if(p.pathname==="/bank/resolve")return Response.json({status:true,data:{account_number:p.searchParams.get("account_number"),account_name:"Fixture Agent A"}});
  if(p.pathname==="/subaccount"){
   creates++;const data=JSON.parse(options.body);assert.equal(data.settlement_bank,"999");assert.equal(data.account_number,"0000001234");assert.equal(data.percentage_charge,100);
   return Response.json({status:true,data:{subaccount_code:"ACCT_createdFixture"}});
  }
  if(p.pathname==="/subaccount/ACCT_createdFixture")return Response.json({status:true,data:{subaccount_code:"ACCT_createdFixture",domain:"live",integration:2159180,active:true,is_verified:true,currency:"NGN",account_name:"Fixture Agent A",settlement_bank:"Fixture Bank",account_number:"0000001234"}});
  throw Error("unexpected provider action");
 });
 const input={bankCode:"999",accountNumber:"0000001234",accountName:"Fixture Agent A",confirmed:true,consent:true};
 await assert.rejects(service.provision("agent-a",{...input,consent:false}));
 await assert.rejects(service.provision("agent-a",{...input,accountName:"Wrong name"}));
 const r=await service.provision("agent-a",input);
 assert.equal(creates,1);assert.equal(r.candidate_subaccount,"ACCT_createdFixture");assert.equal(r.subaccount,null);
 assert.equal(f.raw.prepare("SELECT count(*) n FROM staged_paystack_agent_verified").get().n,0);
 assert.ok(!JSON.stringify(f.raw.prepare("SELECT * FROM staged_paystack_agent_provisioning").all()).includes("0000001234"));
 await assert.rejects(service.provision("agent-a",input));assert.equal(creates,1);
 await assert.rejects(service.bind("staff-founder",{requestId:r.id,subaccount:"ACCT_createdFixture",approvalReference:"fixture-case",reviewed:false}));
 const bound=await service.bind("staff-founder",{requestId:r.id,subaccount:"ACCT_createdFixture",approvalReference:"fixture-case",reviewed:true});
 assert.equal(bound.subaccount,"ACCT_createdFixture");
 assert.equal(f.raw.prepare("SELECT status FROM members WHERE id='agent-a'").get().status,"pending");
 assert.equal(f.raw.prepare("SELECT count(*) n FROM staged_paystack_agent_verified").get().n,1);
 await service.withdraw("agent-a");
 assert.equal(f.raw.prepare("SELECT count(*) n FROM staged_paystack_agent_verified").get().n,0);
});
test("ambiguous provision outcome is review-only and never repeats a provider creation",async t=>{
 const f=await setup(t);
 for(const n of ["website-paystack-agent-bindings","website-agent-payout-recruitment"])f.raw.exec(readFileSync(new URL("../database/staged/"+n+".sql",import.meta.url),"utf8"));
 Object.assign(f.env,{EMORVA_PAYSTACK_AGENT_BINDINGS_SCHEMA:"ready",EMORVA_AGENT_PAYOUT_RECRUITER_SCHEMA:"ready",EMORVA_AGENT_PAYOUT_PROVISIONING:"approved"});
 const {agentBindingService}=await import("../functions/_lib/paystack-agent-bindings.js");let creates=0;
 const service=agentBindingService(f.env,async url=>{const p=new URL(url);if(p.pathname==="/bank")return Response.json({status:true,data:[{code:"999",name:"Fixture Bank",active:true}]});if(p.pathname==="/bank/resolve")return Response.json({status:true,data:{account_number:"0000001234",account_name:"Fixture Agent A"}});if(p.pathname==="/subaccount"){creates++;throw Error("synthetic provider timeout");}throw Error("unexpected");});
 const input={bankCode:"999",accountNumber:"0000001234",accountName:"Fixture Agent A",confirmed:true,consent:true};
 const r=await service.provision("agent-a",input);assert.equal(r.provisioning_state,"review");assert.equal(r.subaccount,null);
 await assert.rejects(service.provision("agent-a",input));assert.equal(creates,1);
});

test("verified pending recruiters qualify for direct split only; revoked binding blocks payment",async t=>{
 const f=await setup(t,{recruiter:true});
 assert.equal((await f.handler.quote("finder",id)).amountMinor,null);
 const {agentBindingService}=await import("../functions/_lib/paystack-agent-bindings.js");
 const service=agentBindingService(f.env,async url=>{const k=new URL(url).pathname.split("/").at(-1);return Response.json({status:true,data:{subaccount_code:k,domain:"live",integration:2159180,active:true,is_verified:true,currency:"NGN",account_name:k.endsWith("fixtureA")?"Fixture Agent A":"Fixture Agent B",settlement_bank:"Fixture Bank",account_number:k.endsWith("fixtureA")?"0000001234":"0000005678"}});});
 for(const [agent,letter,digits] of [["agent-a","A","1234"],["agent-b","B","5678"]]){
  const r=await service.request(agent,{beneficiaryName:"Fixture Agent "+letter,bankName:"Fixture Bank",lastFour:digits,consent:true});
  await service.bind("staff-founder",{requestId:r.id,subaccount:"ACCT_fixture"+letter,approvalReference:"fixture-case",reviewed:true});
 }
 assert.equal(f.raw.prepare("SELECT count(*) n FROM staged_intro_build_wave_split_eligible").get().n,0);
 assert.equal((await f.handler.quote("finder",id)).amountMinor,700000);
 await f.open();assert.equal(f.order().state,"pending");
 await service.withdraw("agent-b");
 await new Promise(r=>setTimeout(r,5));
 assert.equal((await f.handler.refresh("finder",id)).state,"review");
 assert.equal(f.order().released_at,null);
});

import {manualIntroPayables} from "../functions/_lib/manual-intro-payables.js";
test("explicit manual route approval required; cross network collects direct with exact payable allocations and one verified release",async t=>{
 const f=await setup(t,{recruiter:true,manual:true});
 f.env.EMORVA_PAYSTACK_INTRO_MANUAL_COLLECTION="disabled";
 assert.equal((await f.handler.quote("finder",id)).amountMinor,null);await assert.rejects(f.open());
 f.env.EMORVA_PAYSTACK_INTRO_MANUAL_COLLECTION="approved";
 f.env.EMORVA_PAYSTACK_INTRO_MANUAL_PROVIDER_APPROVAL="disabled";assert.equal(manualIntroAvailable(f.env),false);assert.equal((await f.handler.quote("finder",id)).amountMinor,null);await assert.rejects(f.open());
 f.env.EMORVA_PAYSTACK_INTRO_MANUAL_PROVIDER_APPROVAL="approved";assert.equal(manualIntroAvailable(f.env),true);
 assert.equal((await f.handler.quote("finder",id)).amountMinor,700000);
 assert.equal((await f.handler.quote("peer",id)).amountMinor,null);
 await f.open();await f.open();assert.equal(f.getInitializations(),1);
 assert.equal("split" in f.getPayload(),false);
 assert.equal(f.raw.prepare("SELECT count(*) n FROM staged_intro_manual_payables").get().n,0);
 await new Promise(r=>setTimeout(r,5));assert.equal((await f.handler.refresh("finder",id)).state,"success");
 assert.deepEqual((await f.contacts.get("finder",id)).peer,{telegram:"FixturePeer"});
 await f.handler.refresh("finder",id);
 const service=manualIntroPayables(f.env);
 await assert.rejects(service.list("finder"),/Founder/);
 const report=await service.list("staff-founder");assert.equal(report.totals.owedMinor,630000);assert.equal(report.payables.length,2);
 assert.equal(report.payables[0].platformGrossMinor,70000);assert.deepEqual(report.collected,{orderCount:1,grossMinor:700000,platformGrossMinor:70000,providerFeesMinor:10000,platformAfterFeesMinor:60000});
 const a={reference:f.order().reference,agentId:"agent-a",amountMinor:315000,transferReference:"BANK-TEST-001",confirmed:true,providerSettled:true};
 await assert.rejects(service.record("finder",a),/Founder/);
 await assert.rejects(service.record("staff-founder",{...a,providerSettled:false}));
 await assert.rejects(service.record("staff-founder",{...a,amountMinor:450000}));
 await service.record("staff-founder",a);await service.record("staff-founder",a);
 await assert.rejects(service.record("staff-founder",{...a,agentId:"agent-b"}));
 assert.equal((await service.list("staff-founder")).totals.owedMinor,315000);
 await f.handler.receive({event:"charge.dispute.create",data:{transaction:{reference:f.order().reference,id:123456}}});
 const hold=await service.list("staff-founder");
 assert.equal(hold.collected.orderCount,0);assert.equal(hold.collected.grossMinor,0);assert.equal(hold.totals.owedMinor,0);assert.equal(hold.totals.heldMinor,315000);assert.equal(hold.totals.settledReviewMinor,315000);
 await assert.rejects(service.record("staff-founder",{...a,agentId:"agent-b",transferReference:"BANK-TEST-002"}));
 assert.equal((await f.contacts.get("finder",id)).available,false);
});
test("same agent direct-all allocation, no payable on mismatch, no parallel route",async t=>{
 const f=await setup(t,{recruiter:true,manual:true,same:true});
 await f.open();
 assert.throws(()=>f.raw.prepare("INSERT INTO staged_intro_paystack_orders SELECT * FROM staged_intro_manual_orders").run());
 f.override({split:{type:"flat",subaccounts:[{subaccount:"ACCT_fixtureA",share:450000}]}});
 await new Promise(r=>setTimeout(r,5));await assert.rejects(f.handler.refresh("finder",id));
 assert.equal(f.order().state,"review");assert.equal(f.raw.prepare("SELECT count(*) n FROM staged_intro_manual_payables").get().n,0);
});
test("same agent manual success creates exactly one payable, and gate-off reconciliation remains possible",async t=>{
 const f=await setup(t,{recruiter:true,manual:true,same:true});await f.open();
 f.env.EMORVA_PAYSTACK_INTRO_MANUAL_COLLECTION="disabled";
 await new Promise(r=>setTimeout(r,5));await f.handler.refresh("finder",id);
 const report=await manualIntroPayables(f.env).list("staff-founder");
 assert.equal(report.payables.length,1);assert.equal(report.totals.owedMinor,450000);assert.equal(report.payables[0].platformGrossMinor,50000);
});

test("one verified agent uses direct-all, later verified second agent cannot switch existing manual order to split",async t=>{
 const f=await setup(t,{recruiter:true,manual:true});
 const {agentBindingService}=await import("../functions/_lib/paystack-agent-bindings.js");
 const service=agentBindingService(f.env,async url=>{const k=new URL(url).pathname.split("/").at(-1);return Response.json({status:true,data:{subaccount_code:k,domain:"live",integration:2159180,active:true,is_verified:true,currency:"NGN",account_name:k.endsWith("fixtureA")?"Fixture Agent A":"Fixture Agent B",settlement_bank:"Fixture Bank",account_number:k.endsWith("fixtureA")?"0000001234":"0000005678"}});});
 const bind=async(letter,digits)=>{
  const r=await service.request("agent-"+letter.toLowerCase(),{beneficiaryName:"Fixture Agent "+letter,bankName:"Fixture Bank",lastFour:digits,consent:true});
  await service.bind("staff-founder",{requestId:r.id,subaccount:"ACCT_fixture"+letter,approvalReference:"fixture-case",reviewed:true});
 };
 await bind("A","1234");await f.open();
 assert.equal("split" in f.getPayload(),false);
 await bind("B","5678");await f.open();assert.equal(f.getInitializations(),1);
 await new Promise(r=>setTimeout(r,5));await f.handler.refresh("finder",id);
 assert.equal(f.raw.prepare("SELECT count(*) n FROM staged_intro_paystack_orders").get().n,0);
 assert.equal((await manualIntroPayables(f.env).list("staff-founder")).totals.owedMinor,630000);
});

test("verified reversal freezes previously released manual payables; provider mismatch cannot restore them",async t=>{
 const f=await setup(t,{recruiter:true,manual:true,same:true});await f.open();
 await new Promise(r=>setTimeout(r,5));await f.handler.refresh("finder",id);
 f.override({status:"reversed"});assert.equal((await f.handler.refresh("finder",id)).state,"review");
 assert.equal((await manualIntroPayables(f.env).list("staff-founder")).totals.heldMinor,450000);
 f.override({status:"success"});await f.handler.refresh("finder",id);
 assert.equal((await manualIntroPayables(f.env).list("staff-founder")).totals.owedMinor,0);
});

import {createHash} from "node:crypto";
import {onRequestGet as manualPayoutGet,onRequestPost as manualPayoutPost} from "../functions/api/manual-intro-payables.js";
test("manual payout HTTP desk requires exact founder session and same origin",async t=>{
 const f=await setup(t,{recruiter:true,manual:true,same:true});
 await f.open();await new Promise(r=>setTimeout(r,5));await f.handler.refresh("finder",id);
 const subject="4bebdfea-7892-456a-9a70-005544b67891",ft="a".repeat(64),at="b".repeat(64);
 Object.assign(f.env,{FOUNDER_SUPABASE_SIGNIN_ENABLED:"true",FOUNDER_SUPABASE_SUBJECT:subject,EMAIL_SIGNIN_ENABLED:"true",EMORVA_AUTH_URL:"https://test.supabase.co",EMORVA_AUTH_PUBLISHABLE_KEY:"sb_publishable_example"});
 f.raw.prepare("INSERT INTO email_member_identities VALUES(?,?)").run(subject,"staff-founder");
 for(const [token,m] of [[ft,"staff-founder"],[at,"agent-a"]])f.raw.prepare("INSERT INTO email_web_sessions VALUES(?,?,?)").run(createHash("sha256").update(token).digest("hex"),m,9999999999);
 const origin="https://emorva.afrinethub.com.ng";
 const request=(token,body,site=origin)=>new Request(origin+"/api/manual-intro-payables",{method:body?"POST":"GET",headers:{...(token?{cookie:"__Host-emorva-email="+token}:{}),origin:site,"content-type":"application/json"},...(body?{body:JSON.stringify(body)}:{})});
 for(const token of [null,at])assert.equal((await manualPayoutGet({request:request(token),env:f.env})).status,403);
 const result=await manualPayoutGet({request:request(ft),env:f.env});assert.equal(result.status,200);assert.equal((await result.json()).totals.owedMinor,450000);
 const data={reference:f.order().reference,agentId:"agent-a",amountMinor:450000,transferReference:"BANK-REF-ONLY",providerSettled:true,confirmed:true};
 assert.equal((await manualPayoutPost({request:request(at,data),env:f.env})).status,403);
 assert.ok((await manualPayoutPost({request:request(ft,data,"https://bad.example"),env:f.env})).status>=400);
 assert.equal((await manualPayoutPost({request:request(ft,data),env:f.env})).status,200);
 assert.equal((await manualIntroPayables(f.env).list("staff-founder")).totals.owedMinor,0);
});

test("manual fallback works through the existing compact free-tier settings binding",async t=>{
 const f=await setup(t,{recruiter:true,manual:true,same:true});
 const keys=["EMORVA_AGENT_PAYOUT_RECRUITER_SCHEMA","EMORVA_PAYSTACK_INTRO_MANUAL_SCHEMA","EMORVA_PAYSTACK_INTRO_MANUAL_COLLECTION","EMORVA_PAYSTACK_INTRO_MANUAL_OWNER_APPROVAL","EMORVA_PAYSTACK_INTRO_MANUAL_PROVIDER_APPROVAL"];
 const flags=Object.fromEntries(keys.map(k=>[k,f.env[k]]));for(const k of keys)delete f.env[k];
 f.env.EMORVA_AGENT_RELEASE_CONFIG=JSON.stringify(flags);
 assert.equal(manualIntroAvailable(f.env),true);
 assert.equal((await f.handler.quote("finder",id)).amountMinor,500000);
 await f.open();await new Promise(r=>setTimeout(r,5));await f.handler.refresh("finder",id);
 assert.equal((await manualIntroPayables(f.env).list("staff-founder")).totals.owedMinor,450000);
 assert.equal((await f.contacts.get("finder",id)).available,true);
 f.env.EMORVA_PAYSTACK_INTRO_MANUAL_PROVIDER_APPROVAL="disabled";
 assert.equal(manualIntroAvailable(f.env),false);
});