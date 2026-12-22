import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import {createIntroductionContacts,normalizeIntroductionContacts} from "../functions/_lib/introduction-contacts.js";
import {confirmIntroExchange} from "../functions/_lib/intro-exchange.js";
import {createWebsitePaidFlow} from "../functions/_lib/website-paid-flow.js";
import {createWebCreditRecovery} from "../functions/_lib/web-credit-recovery.js";
import {agentWorkspaceSql} from "../functions/_lib/agent-workspace.js";
import {onRequestGet,onRequestPost} from "../functions/api/introduction-contacts.js";
import {issueHandoff,redeemHandoff,webCookie} from "../functions/_lib/telegram-web-session.js";
import {boot,prepare,person,valid} from "./helpers/website-fixture.js";

const finder=person("ada"),recipient=person("tunde");
const finderContacts={telegram:"FixtureSender",whatsapp:"+12025550104",snapchat:"fixture.sender"};
const recipientContacts={telegram:"FixtureRecipient",whatsapp:"+12025550103",snapchat:"fixture.peer"};
const hidden={available:false};

async function setup(t,{joint=false,marked=true,confirmations=2}={}){
 const {raw,env}=boot();
 t.after(()=>raw.close());
 for(const file of ["website-intro-exchange","website-introduction-contacts"]){
  raw.exec(readFileSync(new URL("../database/staged/"+file+".sql",import.meta.url),"utf8"));
 }
 Object.assign(env,{WEBSITE_CONNECTIONS_ENABLED:"true",WEBSITE_INTRODUCTION_CONTACTS_V1_ENABLED:"true",
  MEMBER_BLOCKING_GUARDS_REQUIRED:"true",WEBSITE_TWO_PAYER_CHECKOUT_ENABLED:joint?"true":"false",
  WEBSITE_CREDIT_REVERSALS_ENABLED:"true",OPERATIONS_ROLES_ENABLED:"true"});
 const flow=createWebsitePaidFlow(env);
 await prepare(raw,flow);
 const {referral_code:referral}=raw.prepare("SELECT referral_code FROM referral_credit_agents WHERE agent_id='agent'").get();
 raw.prepare(agentWorkspaceSql.chooseAgent).run("tunde",referral);
 raw.exec("INSERT INTO referral_credit_allocations(id,lot_id,agent_id,recipient_id,sale_reference,units) VALUES"+
  "('test-finder','lot','agent','ada','TEST-CF',6500),('test-peer','lot','agent','tunde','TEST-CP',5000)");
 const {id}=await flow.request(finder,{recipientId:recipient.memberId,intent:"fwb"});
 if(marked){
  raw.prepare("INSERT INTO staged_intro_exchanges(connection_id) VALUES(?)").run(id);
  raw.prepare("UPDATE introduction_requests SET state='both_accepted',requester_approved_at=datetime('now'),recipient_approved_at=datetime('now') WHERE id=?").run(id);
  if(confirmations>=1)await confirmIntroExchange(env.DB,id,finder.memberId);
  if(confirmations>=2)await confirmIntroExchange(env.DB,id,recipient.memberId);
 } else await flow.decide(recipient,id,"accept");
 const contacts=createIntroductionContacts(env);
 const settle=async(who=finder)=>{
  const quote=await flow.quote(who,id);
  return flow.settle(who,{connectionId:id,quoteId:quote.quoteId});
 };
 const saveBoth=async()=>{
  await contacts.set("ada",id,true,finderContacts);
  await contacts.set("tunde",id,true,recipientContacts);
 };
 return {raw,env,id,contacts,settle,saveBoth,flow};
}
test("accepts only validated selected handles and WhatsApp; no arbitrary addresses or links",()=>{
 assert.deepEqual(normalizeIntroductionContacts({telegram:" @FixtureSender ",whatsapp:"+1 (202) 555-0104",snapchat:""}),{telegram:"FixtureSender",whatsapp:"+12025550104"});
 for(const raw of [null,[],{}, {telegram:"https://t.me/test"}, {snapchat:"@f/oo"}, {whatsapp:"2025550104"}, {email:"test@example.com"}, {telegram:["team"]}, {telegram:"\u0000test"}])
  assert.throws(()=>normalizeIntroductionContacts(raw),valid(400));
});
test("only marked pairs with both final confirmations may consent; conservative origin and flag gates",async t=>{
 const {id,env,contacts}=await setup(t,{confirmations:1});
 assert.deepEqual(await contacts.get("ada",id),hidden);
 await assert.rejects(contacts.set("tunde",id,true,recipientContacts),valid(404));
 const url="https://app.example.test/api/introduction-contacts?introductionId="+id;
 for(const headers of [{origin:"https://other.example.test"},{ "sec-fetch-site":"cross-site" }]){
  const response=await onRequestGet({request:new Request(url,{headers}),env});
  assert.equal(response.status,403);
  assert.match(response.headers.get("cache-control"),/no-store/);
 }
 const telegram=await onRequestGet({request:new Request(url,{headers:{authorization:"tma test"}}),env});
 assert.deepEqual(await telegram.json(),hidden);
 env.WEBSITE_INTRODUCTION_CONTACTS_V1_ENABLED="false";
 assert.deepEqual(await (await onRequestGet({request:new Request(url),env})).json(),hidden);
 assert.equal((await onRequestPost({request:new Request(url,{method:"POST"}),env})).status,404);
});
test("never offers contact bundle on legacy-only pairs",async t=>{
 const {id,contacts}=await setup(t,{marked:false});
 assert.deepEqual(await contacts.get("ada",id),hidden);
 await assert.rejects(contacts.set("ada",id,true,finderContacts),valid(404));
});
test("pre-payment returns only own contacts; a label cannot release them; settlement plus both opt-ins does",async t=>{
 const {id,raw,contacts,settle}=await setup(t);
 assert.deepEqual(await contacts.set("ada",id,true,finderContacts),{shared:true});
 await assert.rejects(contacts.set("outsider",id,true,finderContacts),valid(404));
 assert.deepEqual(await contacts.get("outsider",id),hidden);
 assert.deepEqual(await contacts.get("tunde",id),{available:true,state:"pending_payment",own:null,peer:null});
 await contacts.set("tunde",id,true,recipientContacts);
 assert.deepEqual(await contacts.get("tunde",id),{available:true,state:"pending_payment",own:recipientContacts,peer:null});
 const stored=raw.prepare("SELECT value_encrypted FROM staged_intro_contact_bundles WHERE connection_id=?").all(id);
 assert.equal(stored.length,2);
 assert.ok(stored.every(x=>!x.value_encrypted.includes("Fixture")&&!x.value_encrypted.includes("1202555")));
 raw.prepare("UPDATE introduction_requests SET state='completed' WHERE id=?").run(id);
 assert.deepEqual(await contacts.get("ada",id),hidden);
 raw.prepare("UPDATE introduction_requests SET state='pending_payment' WHERE id=?").run(id);
 assert.equal((await settle()).state,"completed");
 assert.deepEqual(await contacts.get("ada",id),{available:true,state:"completed",own:finderContacts,peer:recipientContacts});
 assert.equal((await contacts.get("tunde",id)).peer.whatsapp,finderContacts.whatsapp);
 assert.deepEqual(await contacts.set("ada",id,false),{shared:false});
 assert.equal((await contacts.get("ada",id)).peer,null);
 assert.equal((await contacts.get("tunde",id)).peer,null);
 assert.equal((await contacts.get("tunde",id)).own.telegram,recipientContacts.telegram);
});
test("a joint payment cannot release contact until both confirmation debits settle; a reversal purges consent",async t=>{
 const {id,raw,env,contacts,settle,saveBoth}=await setup(t,{joint:true});
 await saveBoth();
 assert.equal((await settle()).state,"awaiting_peer");
 assert.equal((await contacts.get("ada",id)).peer,null);
 assert.equal((await contacts.get("tunde",id)).peer,null);
 const peer=await settle(recipient);
 assert.equal(peer.state,"completed");
 assert.deepEqual((await contacts.get("tunde",id)).peer,finderContacts);
 // Simulate a damaged joint ledger: keeping the finder record alone cannot release either side.
 const peerDebit=raw.prepare("SELECT * FROM staged_website_joint_peer_spends").get();
 const trigger=raw.prepare("SELECT sql FROM sqlite_schema WHERE name='staged_website_joint_peer_immutable_delete'").get().sql;
 raw.exec("SAVEPOINT missing_peer; DROP TRIGGER staged_website_joint_peer_immutable_delete; DELETE FROM staged_website_joint_peer_spends;");
 assert.deepEqual(await contacts.get("tunde",id),hidden);
 raw.exec("ROLLBACK TO missing_peer; RELEASE missing_peer;");
 assert.ok(trigger);
 assert.equal(raw.prepare("SELECT id FROM staged_website_joint_peer_spends").get().id,peerDebit.id);
 const recovery=createWebCreditRecovery(env);
 await recovery.reverse(person("finance"),{spendId:peer.receipt.id,caseRef:"TEST-CONTACT-REVERSE",reason:"verified_error"});
 assert.deepEqual(await contacts.get("tunde",id),hidden);
 assert.equal(raw.prepare("SELECT COUNT(*) n FROM staged_intro_contact_bundles").get().n,0);
});
test("active age assurance, expiry and blocks are checked on every post-settlement read",async t=>{
 const {id,raw,contacts,settle,saveBoth}=await setup(t);
 await saveBoth();await settle();
 raw.exec("UPDATE members SET adult_assurance_status='failed' WHERE id='tunde';");
 assert.deepEqual(await contacts.get("ada",id),hidden);
 raw.exec("UPDATE members SET adult_assurance_status='passed' WHERE id='tunde';");
 raw.exec("SAVEPOINT expired; UPDATE introduction_requests SET expires_at='2000-01-01';");
 assert.deepEqual(await contacts.get("ada",id),hidden);
 raw.exec("ROLLBACK TO expired; RELEASE expired;");
 raw.exec("INSERT INTO member_blocks(blocker_id,blocked_id) VALUES('tunde','ada'); DELETE FROM member_blocks;");
 assert.deepEqual(await contacts.get("ada",id),hidden);
 assert.equal(raw.prepare("SELECT COUNT(*) n FROM staged_intro_contact_bundles").get().n,0);
 await assert.rejects(contacts.set("tunde",id,true,recipientContacts),valid(404));
});


test("signed website sessions can share and see only the matched contact after payment",async t=>{
 const {id,raw,env,settle}=await setup(t);
 raw.exec(readFileSync(new URL("../database/staged/telegram-web-session.sql",import.meta.url),"utf8"));
 raw.exec("UPDATE members SET telegram_user_id='10102' WHERE id='ada';");
 Object.assign(env,{TELEGRAM_WEB_SIGNIN_ENABLED:"true",TELEGRAM_BOT_TOKEN:"synthetic"});
 const origin="https://app.example.test",url=origin+"/api/introduction-contacts";
 const signIn=async(tg)=>{
  const {code,pin}=await issueHandoff(env,tg);
  return webCookie(await redeemHandoff(env,code,pin)).split(";")[0];
 };
 const a=await signIn("10102"),b=await signIn("10101");
 const read=cookie=>onRequestGet({env,request:new Request(url+"?introductionId="+id,{headers:cookie?{cookie}:{}})});
 const post=(cookie,body)=>onRequestPost({env,request:new Request(url,{method:"POST",headers:{
  cookie,origin,"content-type":"application/json",
 },body:JSON.stringify({introductionId:id,...body})})});
 assert.equal((await read()).status,401);
 assert.equal((await post(a,{share:true,contacts:finderContacts})).status,200);
 assert.equal((await post(b,{share:true,contacts:recipientContacts})).status,200);
 const before=await read(b);
 assert.equal(before.headers.get("cache-control"),"private, no-store");
 assert.deepEqual(await before.json(),{available:true,state:"pending_payment",own:recipientContacts,peer:null});
 await settle();
 assert.deepEqual(await (await read(a)).json(),{available:true,state:"completed",own:finderContacts,peer:recipientContacts});
 assert.equal((await post(b,{share:false})).status,200);
 assert.equal((await (await read(a)).json()).peer,null);
});


test("withdrawal after a valid quote blocks the debit inside SQLite until both bundles exist",async t=>{
 const {id,raw,contacts,saveBoth,settle,flow}=await setup(t);
 await saveBoth();
 const quote=await flow.quote(finder,id);
 await contacts.set("tunde",id,false);
 assert.throws(()=>raw.prepare(
  "INSERT INTO staged_web_connection_spends(id,quote_id,connection_id,payer_id,units) VALUES('blocked-debit',?,?,?,?)",
 ).run(quote.quoteId,id,"ada",quote.units),/Both members must save their contact details before payment/);
 assert.equal(raw.prepare("SELECT COUNT(*) n FROM staged_web_connection_spends").get().n,0);
 assert.equal(raw.prepare("SELECT state FROM introduction_requests WHERE id=?").get(id).state,"pending_payment");
 assert.equal((await contacts.get("ada",id)).peer,null);
 await contacts.set("tunde",id,true,recipientContacts);
 assert.equal((await settle()).state,"completed");
 assert.deepEqual((await contacts.get("ada",id)).peer,recipientContacts);
});
