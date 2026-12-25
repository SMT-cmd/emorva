import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import {boot} from "./helpers/website-fixture.js";
import {isDirectConnectionFounder,completeDirectFounderConnection} from "../functions/_lib/founder-direct-connections.js";
import {confirmIntroExchange} from "../functions/_lib/intro-exchange.js";
import {createIntroductionContacts} from "../functions/_lib/introduction-contacts.js";
import {memberSession} from "../functions/_lib/member.js";
import {issueHandoff,redeemHandoff,webCookie} from "../functions/_lib/telegram-web-session.js";
import {onRequestPost as freeRoute} from "../functions/api/intro-founder-free.js";
import {onRequestPost as creditRoute} from "../functions/api/website-checkout.js";
import {onRequestPost as searchRoute} from "../functions/api/search.js";
import {onRequestGet as introList} from "../functions/api/introductions.js";
const id="9cf3f3ca-2900-4a6e-9a32-2ee61c208d34";
const subjects=["1c04762a-d624-47c7-8e3d-2471e1a7476c","6ac445d2-a19d-44b2-8cca-6ab06d0382e6","f55b2b0b-eb16-4c12-a75f-d6d6d969f752"];
const app="https://emorva.example.test";
async function setup(t,{mutual=true,bundles=true,requester="second",intent="friends",entitlement=true}={}){
 const {raw,env}=boot();t.after(()=>raw.close());
 for(const name of ["telegram-web-session","email-web-session","website-intro-exchange","website-introduction-contacts","website-cash-pricing","website-build-wave-introductions","member-location","website-paystack-introductions","website-founder-direct-connections"])
  raw.exec(readFileSync(new URL("../database/staged/"+name+".sql",import.meta.url),"utf8"));
 Object.assign(env,{
  TELEGRAM_WEB_SIGNIN_ENABLED:"true",TELEGRAM_BOT_TOKEN:"fixture",
  MEMBER_BLOCKING_GUARDS_REQUIRED:"true",WEBSITE_CONNECTIONS_ENABLED:"true",
  WEBSITE_INTRO_EXCHANGE_ENABLED:"true",WEBSITE_INTRODUCTION_CONTACTS_V1_ENABLED:"true",
  EMORVA_DIRECT_CONNECTIONS_ENABLED:"true",EMORVA_DIRECT_FOUNDER_SCHEMA:"ready",EMORVA_PAYSTACK_INTRO_SCHEMA:"ready",
  WEBSITE_CHECKOUT_ENABLED:"true",WEBSITE_CREDIT_RECEIPTS_ENABLED:"true",
 });
 raw.exec("INSERT INTO members(id,telegram_user_id,status,adult_assurance_status) VALUES ('owner','101','active','passed'),('second','102','active','passed'),('peer','103','active','passed'),('outsider','104','active','passed'); INSERT INTO staged_founder_roles(member_id) VALUES('owner');");
 for(const [member,index] of [["owner",0],["second",1],["outsider",2]])raw.prepare("INSERT INTO email_member_identities(provider_subject,member_id) VALUES(?,?)").run(subjects[index],member);
 const grant=(member,subject,approver="owner")=>raw.prepare("INSERT INTO staged_intro_direct_founder_entitlements(member_id,provider_subject,approved_by,approval_reference) VALUES(?,?,?,?)").run(member,subject,approver,"fixture-approved-owner");
 if(entitlement){grant("owner",subjects[0]);grant("second",subjects[1]);}
 raw.prepare("INSERT INTO introduction_requests(id,requester_id,recipient_id,intent_id,state,requester_approved_at,recipient_approved_at,expires_at) VALUES(?,?,'peer',?,'requested',datetime('now'),datetime('now'),datetime('now','+20 minutes'))").run(id,requester,intent);
 raw.prepare("INSERT INTO staged_website_connections(id) VALUES(?)").run(id);
 raw.prepare("INSERT INTO staged_intro_exchanges(connection_id) VALUES(?)").run(id);
 raw.prepare("UPDATE introduction_requests SET state='both_accepted' WHERE id=?").run(id);
 await confirmIntroExchange(env.DB,id,requester);
 if(mutual)await confirmIntroExchange(env.DB,id,"peer");
 const contacts=createIntroductionContacts(env);
 if(mutual&&bundles){await contacts.set(requester,id,true,{telegram:"TestSender"});await contacts.set("peer",id,true,{telegram:"TestPeer"});}
 const cookies={};
 for(const [member,telegram] of [["owner","101"],["second","102"],["peer","103"],["outsider","104"]]){
  const {code,pin}=await issueHandoff(env,telegram);
  cookies[member]=webCookie(await redeemHandoff(env,code,pin)).split(";")[0];
 }
 const request=(path,user,data)=>new Request(app+path,{method:data?"POST":"GET",headers:{"content-type":"application/json",origin:app,cookie:cookies[user]},...(data?{body:JSON.stringify(data)}:{})});
 const complete=(user="second",data={id,confirmed:true})=>freeRoute({env,request:request("/api/intro-founder-free",user,data)});
 return {raw,env,contacts,grant,request,complete};
}
test("fee-only exemption uses reviewed canonical identity and never grants admin role",async t=>{
 const {raw,env,grant}=await setup(t,{entitlement:false});
 assert.equal(await isDirectConnectionFounder(env,"second"),false);
 assert.throws(()=>grant("second",subjects[2]),/verified founder/);
 assert.throws(()=>grant("second",subjects[1],"outsider"),/verified founder/);
 grant("second",subjects[1]);
 assert.equal(await isDirectConnectionFounder(env,"second"),true);
 assert.equal(raw.prepare("SELECT count(*) n FROM staged_founder_roles WHERE member_id='second'").get().n,0);
 assert.equal(await isDirectConnectionFounder(env,"outsider"),false);
 raw.exec("UPDATE members SET adult_assurance_status='unverified' WHERE id='second'");
 assert.equal(await isDirectConnectionFounder(env,"second"),false);
});
test("both founder accounts can complete direct mutual connections free; other account cannot",async t=>{
 for(const requester of ["owner","second"]){
  const {raw,env,contacts,complete}=await setup(t,{requester});
  assert.equal((await complete("outsider")).status,403);
  assert.equal((await contacts.get(requester,id)).peer,null);
  const first=await complete(requester);
  assert.equal(first.status,200,await first.clone().text());
  assert.deepEqual(await first.json(),{state:"completed",founderComplimentary:true,replayed:false});
  assert.deepEqual((await contacts.get(requester,id)).peer,{telegram:"TestPeer"});
  assert.deepEqual(await (await complete(requester)).json(),{state:"completed",founderComplimentary:true,replayed:true});
  assert.equal(raw.prepare("SELECT count(*) n FROM staged_intro_direct_founder_releases").get().n,1);
  assert.equal(raw.prepare("SELECT count(*) n FROM staged_intro_paystack_orders").get().n,0);
  assert.equal(raw.prepare("SELECT count(*) n FROM staged_web_connection_spends").get().n,0);
  assert.equal(raw.prepare("SELECT count(*) n FROM staged_intro_build_wave_orders").get().n,0);
  assert.equal((await contacts.get("outsider",id)).available,false);
  await contacts.set("peer",id,false);
  assert.equal((await contacts.get(requester,id)).peer,null);
  assert.equal(await isDirectConnectionFounder(env,"peer"),false);
 }
});
test("missing mutual or contact consent, expired requests and revoked exemption never release contacts",async t=>{
 const unconfirmed=await setup(t,{mutual:false});
 assert.equal((await unconfirmed.complete()).status,409);
 const {raw,env,contacts,complete}=await setup(t,{bundles:false});
 await contacts.set("second",id,true,{telegram:"TestSender"});
 assert.equal((await complete()).status,409);
 await contacts.set("peer",id,true,{telegram:"TestPeer"});
 raw.exec("UPDATE staged_intro_direct_founder_entitlements SET revoked_at=datetime('now') WHERE member_id='second'");
 assert.equal(await isDirectConnectionFounder(env,"second"),false);
 assert.equal((await complete()).status,403);
 assert.equal((await contacts.get("second",id)).peer,null);
 assert.equal(raw.prepare("SELECT count(*) n FROM staged_intro_direct_founder_releases").get().n,0);
 const stale=await setup(t);
 stale.raw.exec("UPDATE introduction_requests SET expires_at=datetime('now','-1 minute')");
 assert.equal((await stale.complete()).status,409);
});
test("direct mode disables old checkout and avoids search grants, debit and synthetic receipts",async t=>{
 const {raw,env,request}=await setup(t);
 const old=await creditRoute({env,request:request("/api/website-checkout","outsider",{action:"quote",connectionId:id})});
 assert.equal(old.status,404);
 await memberSession(request("/api/me","outsider"),env);
 assert.equal(raw.prepare("SELECT count(*) n FROM wallets WHERE member_id='outsider' AND kind='search'").get().n,0);
 raw.exec("INSERT INTO wallets(id,member_id,kind,currency,balance) VALUES('prior','outsider','search','SEARCH',14); INSERT INTO member_profiles(member_id,public_name,age_years,city,state_region,visibility,permits_invites) VALUES('peer','Fixture Peer',27,'Abeokuta','Ogun State','discovery',1); INSERT INTO member_intents(member_id,intent_id) VALUES('peer','friends'); INSERT INTO availability_sessions(id,member_id,intent_id,started_at,expires_at,state,reserve_credits) VALUES('now','peer','friends',datetime('now'),strftime('%Y-%m-%dT%H:%M:%fZ','now','+1 hour'),'reserved',0);");
 const doSearch=async()=>searchRoute({env,request:new Request(app+"/api/search",{method:"POST",headers:{origin:app,cookie:request("/api/me","outsider").headers.get("cookie"),"content-type":"application/json","idempotency-key":"direct-search-fixture-00001"},body:JSON.stringify({intent:"friends",city:"Abeokuta",minAge:18,maxAge:80})})});
 const response=await doSearch();assert.equal(response.status,200,await response.clone().text());
 const first=await response.json();assert.equal(first.creditsUsed,0);assert.equal(first.matches.length,1);
 assert.equal(raw.prepare("SELECT balance FROM wallets WHERE id='prior'").get().balance,14);
 assert.equal(raw.prepare("SELECT units FROM search_requests WHERE id='direct-search-fixture-00001'").get().units,0);
 assert.equal(raw.prepare("SELECT count(*) n FROM ledger_entries WHERE wallet_id='prior'").get().n,0);
 const second=await(await doSearch()).json();assert.equal(second.replayed,true);
 const list=await introList({env,request:request("/api/introductions","second")});
 assert.equal(list.status,200,await list.clone().text());
 const data=await list.json();assert.equal(data.checkoutAvailable,false);assert.equal(data.requests[0].founderFreeConnection,true);
});
test("legacy completion label alone is not a direct payment or free receipt",async t=>{
 const {raw,contacts,env}=await setup(t,{requester:"outsider"});
 raw.exec("UPDATE introduction_requests SET state='completed'");
 assert.deepEqual(await contacts.get("outsider",id),{available:false});
 assert.equal(await isDirectConnectionFounder(env,"outsider"),false);
});
