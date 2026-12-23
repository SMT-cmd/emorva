import assert from "node:assert/strict";
import {createHmac} from "node:crypto";
import {readFileSync} from "node:fs";
import test from "node:test";
import {boot} from "./helpers/website-fixture.js";
import {confirmIntroExchange} from "../functions/_lib/intro-exchange.js";
import {createIntroductionContacts} from "../functions/_lib/introduction-contacts.js";
import {issueHandoff,redeemHandoff,webCookie} from "../functions/_lib/telegram-web-session.js";
import {onRequestPost as payment} from "../functions/api/intro-build-wave.js";
import {onRequestGet as finance} from "../functions/api/finance-operations.js";
import {onRequestPost as event} from "../functions/api/intro-build-wave-events.js";

const id="e9809079-2bf3-40db-98d5-7876a245244f", remoteId="5ab1028f-5559-4d0e-a43e-1ff2a398f213";
const amount=200000, app="https://emorva.test", gateway="https://buildwave.slttradehub.trade";
const pricingVersion="a8cdb93c-bddb-4e83-aa6e-a3fe79efbd66";
const route={pricingVersion,splitKind:"cross_agent",platformAmountMinor:150000,requesterAgent:"agent-a",recipientAgent:"agent-b",intent:"friends",amountMinor:amount,requesterAgentAmountMinor:25000,recipientAgentAmountMinor:25000,splitRoute:"fixture-a-b-friends",splitReference:"fixture-rule-2026"};
const split={pricingVersion,splitKind:route.splitKind,platformAmountMinor:route.platformAmountMinor,splitRoute:route.splitRoute,splitReference:route.splitReference,requesterAgentAmountMinor:25000,recipientAgentAmountMinor:25000};
const apiKey="local fixture API secret - never a deployment key";
const callbackKey="local fixture event secret - never a deployment key";
const sig=(secret,text)=>createHmac("sha256",secret).update(text).digest("hex");

async function setup(t,{both=true,bundles=true,intent="friends",joint=false,same=false}={}){
 const {raw,env}=boot();t.after(()=>raw.close());
 for(const file of ["telegram-web-session","website-intro-exchange","website-introduction-contacts","website-cash-pricing","website-build-wave-introductions"])
  raw.exec(readFileSync(new URL("../database/staged/"+file+".sql",import.meta.url),"utf8"));
 Object.assign(env,{MEMBER_BLOCKING_GUARDS_REQUIRED:"true",WEBSITE_CONNECTIONS_ENABLED:"true",WEBSITE_INTRO_EXCHANGE_ENABLED:"true",
  WEBSITE_INTRODUCTION_CONTACTS_V1_ENABLED:"true",FINANCE_OPERATIONS_ENABLED:"true",OPERATIONS_ROLES_ENABLED:"true",EMORVA_BW_INTRO_FINANCE_REVIEW:"enabled",TELEGRAM_WEB_SIGNIN_ENABLED:"true",TELEGRAM_BOT_TOKEN:"synthetic",
  EMORVA_BW_INTRO_CHECKOUT:"enabled",EMORVA_BW_INTRO_SPLIT:"enabled",EMORVA_BW_INTRO_SPLIT_ROUTES:JSON.stringify([route]),EMORVA_BW_INTRO_READS:"enabled",EMORVA_BW_INTRO_DRAIN:"enabled",EMORVA_BW_PROJECT:"emorva",
  EMORVA_BW_API:apiKey,EMORVA_BW_CALLBACK:callbackKey,EMORVA_BW_SELLER:"Fixture Seller",EMORVA_BW_PROVIDER:"kora",EMORVA_BW_ACCOUNT:"fixture-only",
  EMORVA_BW_INTRO_APPROVED_PRICE_VERSION:pricingVersion});
 raw.exec(`INSERT INTO members(id,telegram_user_id,status,adult_assurance_status)
  VALUES('finder','10101','active','passed'),('peer','10102','active','passed'),('outsider','10103','active','passed'),('finance','10104','active','passed'),('staff-founder','10105','active','passed'),('agent-a','10106','active','passed'),('agent-b','10107','active','passed');
  INSERT INTO member_profiles(member_id,public_name) VALUES('finder','Fixture Finder'),('peer','Fixture Peer');
  INSERT INTO staged_founder_roles(member_id) VALUES('staff-founder');
  INSERT INTO staged_operations_roles(member_id,role,granted_by,granted_at) VALUES('finance','finance','staff-founder',unixepoch());
  INSERT INTO staged_agent_applications(member_id,display_name) VALUES('agent-a','Fixture Agent A'),('agent-b','Fixture Agent B');
  UPDATE staged_agent_applications SET state='approved',decided_by='staff-founder',decided_at=datetime('now'),referral_code='fixture-referral-agent-a' WHERE member_id='agent-a';
  UPDATE staged_agent_applications SET state='approved',decided_by='staff-founder',decided_at=datetime('now'),referral_code='fixture-referral-agent-b' WHERE member_id='agent-b';
  INSERT INTO referral_credit_members(member_id,agent_id) VALUES('finder','agent-a'),('peer','agent-b');`);
 raw.prepare("INSERT INTO staged_intro_cash_pricing_versions(id,created_by,intents_json,same_total_minor,same_agent_minor,cross_total_minor,cross_requester_minor,cross_recipient_minor) VALUES(?,'staff-founder','[\"friends\"]',150000,100000,200000,25000,25000)").run(pricingVersion);
 const expected=same?{...split,splitKind:"same_agent",platformAmountMinor:50000,requesterAgentAmountMinor:100000,recipientAgentAmountMinor:0,splitRoute:"fixture-same",splitReference:"fixture-same-rule"}:split;
 if(same){raw.exec("UPDATE referral_credit_members SET agent_id='agent-a' WHERE member_id='peer'");env.EMORVA_BW_INTRO_SPLIT_ROUTES=JSON.stringify([{...route,...expected,recipientAgent:"agent-a",amountMinor:150000}]);}

 raw.prepare(`INSERT INTO introduction_requests(id,requester_id,recipient_id,intent_id,state,requester_approved_at,recipient_approved_at,expires_at)
  VALUES(?,'finder','peer',?,'requested',datetime('now'),datetime('now'),datetime('now','+20 minutes'))`).run(id,intent);
 raw.prepare("INSERT INTO staged_website_connections(id) VALUES(?)").run(id);
 raw.prepare("INSERT INTO staged_intro_exchanges(connection_id) VALUES(?)").run(id);
 if(joint)raw.prepare("INSERT INTO staged_website_joint_checkout(connection_id) VALUES(?)").run(id);
 raw.prepare("UPDATE introduction_requests SET state='both_accepted' WHERE id=?").run(id);
 await confirmIntroExchange(env.DB,id,"finder");
 if(both)await confirmIntroExchange(env.DB,id,"peer");
 const contacts=createIntroductionContacts(env);
 if(bundles&&both){
  await contacts.set("finder",id,true,{telegram:"FixtureFinder"});
  await contacts.set("peer",id,true,{telegram:"FixturePeer"});
 }
 const order=()=>raw.prepare("SELECT * FROM staged_intro_build_wave_orders WHERE connection_id=?").get(id);
 const intro=()=>raw.prepare("SELECT state,completed_at FROM introduction_requests WHERE id=?").get(id);
 const auth=async telegram=>{
  const {code,pin}=await issueHandoff(env,telegram);
  return webCookie(await redeemHandoff(env,code,pin)).split(";")[0];
 };
 const cookies={finder:await auth("10101"),peer:await auth("10102"),outsider:await auth("10103"),finance:await auth("10104")};
 const request=(action,body={},user="finder",site=app)=>payment({env,request:new Request(app+"/api/intro-build-wave",{
  method:"POST",headers:{"content-type":"application/json",origin:site,...(cookies[user]?{cookie:cookies[user]}:{})},body:JSON.stringify({id,action,...body})
 })});
 const review=(user="finance")=>finance({env,request:new Request(app+"/api/finance-operations",{headers:cookies[user]?{cookie:cookies[user]}:{}})});
 const open=(body={},user="finder")=>request("checkout",{confirmed:true,amountMinor:same?150000:amount,email:"buyer@example.invalid",...body},user);
 let reply=undefined,opens=0;
 t.mock.method(globalThis,"fetch",async(url,options)=>{
  assert.equal(new URL(url).origin,gateway);const path=new URL(url).pathname,data=JSON.parse(options.body);
  assert.equal(options.headers["x-signature"],sig(apiKey,["emorva",options.headers["x-time"],"POST",path,options.body].join("\n")));
  if(path==="/v1/capability"){
   for(const [k,v] of Object.entries(expected))assert.equal(data[k],v);
   
   return Response.json({eligible:true,...expected});
  }
  if(path==="/v1/orders"){
   opens++;assert.equal(data.reference,order().reference);assert.equal(data.amountMinor,same?150000:amount);assert.equal(data.sku,"intro_friends");
   for(const [k,v] of Object.entries(expected))assert.equal(data[k],v);
   
   return Response.json({orderId:remoteId,...expected,checkoutUrl:gateway+"/open/"+"a".repeat(72)});
  }
  if(path==="/v1/status"&&reply)return Response.json(reply);
  throw new Error("Unexpected fixture network request");
 });
 function outcome(status="success",version=2,override={}){
  return {project:"emorva",orderId:remoteId,attempt:"BW-"+remoteId,reference:order().reference,sku:"intro_friends",amountMinor:same?150000:amount,merchant:"Fixture Seller",
   account:"fixture-only",currency:"NGN",environment:"live",provider:"kora",status,version,eventId:"bw-"+version,verified:status!=="pending",agentPayoutStatus:"unverified",...expected,...override};
 }
 async function deliver(value,secret=callbackKey,date=Date.now()){
  const raw=JSON.stringify(value),time=String(date),path="/api/intro-build-wave-events";
  return event({env,request:new Request(app+path,{method:"POST",body:raw,headers:{"x-project":"emorva","x-time":time,"x-signature":sig(secret,["emorva",time,"POST",path,raw].join("\n"))}})});
 }
 return {raw,env,contacts,request,open,review,order,intro,outcome,deliver,setStatus:v=>{reply=v;},opened:()=>opens};
}
test("actual Pages checkout requires both final approvals, saved contact choices, authorized payer, origin and price",async t=>{
 const one=await setup(t,{both:false});
 assert.equal((await one.request("quote")).status,200);
 assert.equal((await (await one.request("quote")).json()).amountMinor,null);
 assert.equal((await one.open()).status,409);
 await confirmIntroExchange(one.env.DB,id,"peer");
 await one.contacts.set("finder",id,true,{telegram:"FixtureFinder"});
 assert.equal((await one.open()).status,409);
 await one.contacts.set("peer",id,true,{telegram:"FixturePeer"});
 assert.equal((await one.open({amountMinor:1})).status,409);
 assert.equal((await one.open({confirmed:false})).status,409);
 assert.equal((await one.open({},"peer")).status,409);
 assert.equal((await one.open({},"outsider")).status,409);
 assert.equal((await one.request("quote",{},"none")).status,403);
 assert.equal((await one.request("quote",{},"finder","https://other.test")).status,403);
 assert.equal((await (await one.request("quote")).json()).amountMinor,amount);
 assert.equal(one.order(),undefined);
});
test("verified signed outcomes release once; duplicate, stale, wrong metadata or invalid signatures never do",async t=>{
 const f=await setup(t);
 const result=await f.open();
 assert.equal(result.status,200);assert.equal(f.order().order_id,remoteId);
 assert.equal((await f.contacts.get("finder",id)).peer,null);
 // Even if a legacy quote already exists, D1 prevents a second payment path.
 f.raw.prepare("INSERT INTO staged_web_connection_quotes(id,connection_id,payer_id,required_units,expires_at) VALUES('old-quote',?,'finder',500,datetime('now','+10 minutes'))").run(id);
 assert.throws(()=>f.raw.prepare("INSERT INTO staged_web_connection_spends(id,quote_id,connection_id,payer_id,units) VALUES('old-spend','old-quote',?,'finder',500)").run(id),/Build Wave payment already reserved/);
 const good=f.outcome();
 assert.equal((await f.deliver(good,"wrong secret")).status,401);
 assert.equal((await f.deliver(good,callbackKey,Date.now()-70000)).status,401);
 for(const override of [{amountMinor:amount+1},{project:"other"},{merchant:"other"},{account:"other"},{provider:"paystack"},{orderId:"other"},{environment:"sandbox"},{currency:"USD"},{verified:false},{attempt:null},{splitRoute:"other-route"},{splitReference:"other-rule"},{splitReference:null},{requesterAgentAmountMinor:25001},{recipientAgentAmountMinor:24999},{recipientAgentAmountMinor:null},{agentPayoutStatus:"paid"},{agentPayoutStatus:null}]){
  assert.equal((await f.deliver(f.outcome("success",2,override))).status,409);
 }
 assert.equal((await f.deliver(f.outcome("pending",1))).status,204);
 assert.equal((await f.contacts.get("finder",id)).peer,null);
 const replies=await Promise.all([f.deliver(good),f.deliver(good),f.deliver(good)]);
 assert.ok(replies.every(r=>r.status===204&&r.headers.get("x-ack")===sig(callbackKey,"ack:bw-2")));
 assert.equal(f.intro().state,"completed");
 const at=f.order().released_at;assert.ok(at);
 assert.equal(f.order().version,2);
 assert.deepEqual((await f.contacts.get("finder",id)).peer,{telegram:"FixturePeer"});
 assert.deepEqual((await f.contacts.get("peer",id)).peer,{telegram:"FixtureFinder"});
 const finance=(await (await f.review()).json());
 assert.deepEqual(finance.exceptions,[]);
 assert.deepEqual(finance.buildWaveReview,[]);
 assert.deepEqual(await f.contacts.get("outsider",id),{available:false});
 assert.equal((await f.deliver(f.outcome("failed",3))).status,204);
 assert.equal(f.order().released_at,at);assert.equal(f.order().state,"success");
 assert.equal((await f.deliver(f.outcome("refunded",4))).status,204);
 assert.equal(f.order().state,"refunded");
 assert.deepEqual(await f.contacts.get("finder",id),{available:false});
 assert.equal(f.raw.prepare("SELECT count(*) AS n FROM staged_intro_contact_bundles").get().n,0);
 assert.equal((await f.deliver(f.outcome("success",5))).status,204);
 assert.equal(f.order().state,"refunded");
});
test("contact edit or withdrawal while checkout is open never grants a late payment access",async t=>{
 const f=await setup(t);
 assert.equal((await f.open()).status,200);
 await f.contacts.set("peer",id,false,null);
 await f.contacts.set("peer",id,true,{telegram:"FixtureReconsented"});
 assert.equal(f.order().invalidated,1);
 assert.equal((await f.deliver(f.outcome())).status,204);
 assert.equal(f.intro().state,"pending_payment");
 assert.equal(f.order().released_at,null);
 assert.equal((await f.contacts.get("finder",id)).peer,null);
 f.setStatus(f.outcome());
 const status=await f.request("status");assert.equal(status.status,200);
 assert.equal((await status.json()).state,"review");
 assert.equal((await f.open()).status,409);
 assert.equal((await f.review("finder")).status,403);
 assert.equal((await f.review("outsider")).status,403);
 assert.equal((await f.review("none")).status,401);
 const review=await f.review();
 assert.match(review.headers.get("cache-control"),/no-store/);
 assert.equal(review.status,200);
 const item=(await review.json()).buildWaveReview[0];
 assert.deepEqual(Object.keys(item).sort(),["amountMinor","attemptRef","provider","reason","reference","verifiedAt"]);
 assert.equal(item.reason,"consent_changed");
 assert.equal(item.attemptRef,"BW-"+remoteId);
 assert.equal((await f.deliver(f.outcome("refunded",4))).status,204);
 assert.deepEqual((await (await f.review()).json()).buildWaveReview,[]);
 f.raw.exec("UPDATE staged_operations_roles SET revoked_at=unixepoch(),revoked_by='staff-founder' WHERE member_id='finance'");
 assert.equal((await f.review()).status,403);
});
test("return/status fetch alone cannot prove payment; provider-verified status recovers a missing callback",async t=>{
 const f=await setup(t);
 assert.equal((await f.open()).status,200);
 f.setStatus(f.outcome("created",0,{eventId:null,verified:false}));
 assert.equal((await (await f.request("status")).json()).state,"created");
 assert.equal((await f.contacts.get("finder",id)).peer,null);
 f.setStatus(f.outcome("success",3,{reference:"another-order"}));
 assert.equal((await f.request("status")).status,409);
 f.setStatus(f.outcome("success",3));
 assert.equal((await (await f.request("status")).json()).state,"success");
 assert.equal(f.intro().state,"completed");
});
test("allowed policy is default off, excludes explicitly adult intents and excludes joint checkout",async t=>{
 await t.test("default off",async t=>{
  const f=await setup(t);
  f.env.EMORVA_BW_INTRO_CHECKOUT="";f.env.EMORVA_BW_INTRO_READS="";f.env.EMORVA_BW_INTRO_DRAIN="";
  assert.deepEqual(await (await f.request("quote")).json(),{amountMinor:null,state:null,reserved:false});
  assert.equal(f.opened(),0);
 });
 await t.test("explicit adult intent is not an approved category",async t=>{
  const f=await setup(t,{intent:"fwb"});
  assert.equal((await f.open()).status,409);
 });
 await t.test("two payers are unsupported",async t=>{
  const f=await setup(t,{joint:true});
  assert.equal((await f.open()).status,409);
 });
});

test("split selection fails closed without exact approved member-agent pair, permission, or amount",async t=>{
 const f=await setup(t);
 for(const routes of [[],[{...route,amountMinor:amount+1}],[{...route,recipientAgent:"agent-a"}],[route,route],[{...route,splitReference:1234}],[{...route,requesterAgentAmountMinor:24999}],[{...route,recipientAgentAmountMinor:null}]]){
  f.env.EMORVA_BW_INTRO_SPLIT_ROUTES=JSON.stringify(routes);
  assert.equal((await (await f.request("quote")).json()).amountMinor,null);
  assert.equal((await f.open()).status,409);
 }
 f.env.EMORVA_BW_INTRO_SPLIT_ROUTES=JSON.stringify([route]);
 f.env.EMORVA_BW_INTRO_SPLIT="";
 assert.equal((await f.open()).status,409);
 f.env.EMORVA_BW_INTRO_SPLIT="enabled";
 f.raw.exec("UPDATE referral_credit_agents SET state='suspended' WHERE agent_id='agent-b'");
 assert.equal((await f.open()).status,409);
 assert.equal(f.order(),undefined);assert.equal(f.opened(),0);
});
test("reserved split remains immutable and provider confirmation must match original reference after mapping changes",async t=>{
 const f=await setup(t);
 assert.equal((await f.open({splitRoute:"attacker",splitReference:"attacker"})).status,200);
 const o=f.order();
 assert.equal(o.requester_agent,route.requesterAgent);assert.equal(o.recipient_agent,route.recipientAgent);
 assert.equal(o.split_route,route.splitRoute);assert.equal(o.split_reference,route.splitReference);
 assert.equal(o.requester_agent_amount_minor,25000);assert.equal(o.recipient_agent_amount_minor,25000);
 assert.throws(()=>f.raw.exec("UPDATE staged_intro_build_wave_orders SET requester_agent_amount_minor=0"),/immutable/);
 assert.throws(()=>f.raw.exec("UPDATE staged_intro_build_wave_orders SET split_route='tampered'"),/immutable/);
 assert.throws(()=>f.raw.exec("UPDATE staged_intro_build_wave_orders SET recipient_agent='agent-a'"),/immutable/);
 assert.throws(()=>f.raw.exec("UPDATE staged_intro_build_wave_orders SET order_id=NULL"),/immutable/);
 f.env.EMORVA_BW_INTRO_SPLIT_ROUTES=JSON.stringify([{...route,splitReference:"replacement"}]);
 assert.equal((await (await f.request("quote")).json()).amountMinor,null);
 assert.equal((await f.open()).status,409);
 assert.equal((await f.deliver(f.outcome("success",2,{splitReference:"replacement"}))).status,409);
 assert.equal((await f.deliver(f.outcome())).status,204);
 assert.equal(f.intro().state,"completed");
 assert.equal(f.order().split_reference,split.splitReference);
});

test("distinct-agent requester pays once, accepting recipient free, and no gender or guide-price inference",async t=>{
 const f=await setup(t);
 f.raw.exec("UPDATE member_profiles SET gender='female' WHERE member_id='finder'; UPDATE member_profiles SET gender='male' WHERE member_id='peer'");
 assert.equal((await f.request("quote",{},"peer")).status,200);
 assert.equal((await (await f.request("quote",{},"peer")).json()).amountMinor,null);
 assert.equal((await f.open({},"peer")).status,409);
 // No price is approved at or below the two fixed allocations.
 f.env.EMORVA_BW_INTRO_APPROVED_PRICE_VERSION=crypto.randomUUID();
 f.env.EMORVA_BW_INTRO_SPLIT_ROUTES=JSON.stringify([{...route,amountMinor:50000}]);
 assert.equal((await f.open({amountMinor:50000})).status,409);
 f.env.EMORVA_BW_INTRO_APPROVED_PRICE_VERSION="";
 assert.equal((await (await f.request("quote")).json()).amountMinor,null);
 f.env.EMORVA_BW_INTRO_APPROVED_PRICE_VERSION=pricingVersion;
 f.env.EMORVA_BW_INTRO_SPLIT_ROUTES=JSON.stringify([route]);
 assert.equal((await f.open()).status,200);
 assert.equal(f.order().amount_minor,amount);
 assert.equal(f.order().amount_minor-f.order().requester_agent_amount_minor-f.order().recipient_agent_amount_minor,150000);
});
test("same-agent cash route is unavailable with a cross-agent rule, existing credit mode remains untouched",async t=>{
 const f=await setup(t);
 f.raw.exec("UPDATE referral_credit_members SET agent_id='agent-a' WHERE member_id='peer'");
 f.env.EMORVA_BW_INTRO_SPLIT_ROUTES=JSON.stringify([{...route,recipientAgent:"agent-a"}]);
 assert.equal((await (await f.request("quote")).json()).amountMinor,null);
 assert.equal((await f.open()).status,409);
 assert.equal(f.order(),undefined);assert.equal(f.opened(),0);
});

test("same-agent approved order allocates just one agent and pins version, total and platform gross",async t=>{
 const f=await setup(t,{same:true});
 assert.equal((await (await f.request("quote")).json()).amountMinor,150000);
 assert.equal((await f.open()).status,200);
 const order=f.order();
 assert.equal(order.split_kind,"same_agent");assert.equal(order.requester_agent,order.recipient_agent);
 assert.equal(order.requester_agent_amount_minor,100000);assert.equal(order.recipient_agent_amount_minor,0);
 assert.equal(order.platform_amount_minor,50000);assert.equal(order.pricing_version,pricingVersion);
 assert.throws(()=>f.raw.exec("UPDATE staged_intro_build_wave_orders SET platform_amount_minor=1"),/immutable/);
 assert.equal((await f.deliver(f.outcome("success",2,{platformAmountMinor:1}))).status,409);
 f.env.EMORVA_BW_INTRO_APPROVED_PRICE_VERSION="";
 assert.equal((await f.deliver(f.outcome())).status,204);
 assert.equal(f.intro().state,"completed");
});
