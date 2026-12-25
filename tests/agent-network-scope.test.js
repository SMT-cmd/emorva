import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import {boot} from "./helpers/website-fixture.js";
import {issueHandoff,redeemHandoff,webCookie} from "../functions/_lib/telegram-web-session.js";
import {onRequestPost as search} from "../functions/api/search.js";
import {onRequestPost as intro} from "../functions/api/introductions.js";
import {scopedConnection} from "../functions/_lib/agent-network.js";
const ids=Array.from({length:5},(_,i)=>"10000000-0000-4000-8000-00000000000"+(i+1));
const [owner,same,cross,none,suspended]=ids;
const app="https://emorva.example.test";
async function fixture(t){
 const {raw,env}=boot();t.after(()=>raw.close());
 for(const name of ["telegram-web-session","email-web-session","website-intro-exchange","website-introduction-contacts","website-cash-pricing","website-build-wave-introductions","website-paystack-introductions","website-founder-direct-connections","website-agent-network-scope","member-location"])raw.exec(readFileSync(new URL("../database/staged/"+name+".sql",import.meta.url),"utf8"));
 Object.assign(env,{TELEGRAM_WEB_SIGNIN_ENABLED:"true",TELEGRAM_BOT_TOKEN:"fixture",MEMBER_BLOCKING_GUARDS_REQUIRED:"true",WEBSITE_CONNECTIONS_ENABLED:"true",WEBSITE_INTRO_EXCHANGE_ENABLED:"true",WEBSITE_INTRODUCTION_CONTACTS_V1_ENABLED:"true",EMORVA_DIRECT_CONNECTIONS_ENABLED:"true",EMORVA_DIRECT_FOUNDER_SCHEMA:"ready",EMORVA_PAYSTACK_INTRO_SCHEMA:"ready",EMORVA_AGENT_NETWORK_ENABLED:"true",EMORVA_AGENT_NETWORK_SCHEMA:"ready"});
 const add=raw.prepare("INSERT INTO members(id,telegram_user_id,status,adult_assurance_status) VALUES (?,?,'active','passed')");
 for(const [i,id] of ids.entries()){
  add.run(id,String(100+i));
  raw.prepare("INSERT INTO member_profiles(member_id,public_name,city,age_years,visibility,permits_invites) VALUES (?,?,'Abeokuta',25,'discovery',1)").run(id,id);
  raw.prepare("INSERT INTO member_intents(member_id,intent_id) VALUES (?,'friends')").run(id);
  raw.prepare("INSERT INTO availability_sessions(id,member_id,intent_id,started_at,expires_at,state,reserve_credits) VALUES (?,?,'friends',strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now','+1 hour'),'reserved',0)").run(id,id);
 }
 raw.prepare("INSERT INTO staged_founder_roles(member_id) VALUES (?)").run(owner);
 for(const [agent,tg] of [["agent-a","111"],["agent-b","112"],["agent-c","113"]]){
  add.run(agent,tg);
  raw.prepare("INSERT INTO staged_agent_applications(member_id,display_name) VALUES (?,?)").run(agent,agent);
  raw.prepare("UPDATE staged_agent_applications SET state='approved',decided_by=?,decided_at=datetime('now'),referral_code=? WHERE member_id=?").run(owner,"referral-code-approved-"+agent,agent);
  raw.prepare("INSERT OR IGNORE INTO referral_credit_agents(agent_id,referral_code) VALUES (?,?)").run(agent,"referral-code-approved-"+agent);
 }
 for(const [member,agent] of [[owner,"agent-a"],[same,"agent-a"],[cross,"agent-b"],[suspended,"agent-c"]])raw.prepare("INSERT INTO referral_credit_members(member_id,agent_id) VALUES (?,?)").run(member,agent);
 raw.exec("UPDATE referral_credit_agents SET state='suspended' WHERE agent_id='agent-c'");
 const {code,pin}=await issueHandoff(env,"100"),cookie=webCookie(await redeemHandoff(env,code,pin)).split(";")[0];
 const post=(path,data,key)=>new Request(app+path,{method:"POST",headers:{origin:app,cookie,"content-type":"application/json",...(key?{"idempotency-key":key}:{})},body:JSON.stringify(data)});
 const find=(data={},key="network-search-fixture-00001")=>search({env,request:post("/api/search",{intent:"friends",city:"Abeokuta",minAge:18,maxAge:80,...data},key)});
 const invite=(target,data={})=>intro({env,request:post("/api/introductions",{recipientId:target,intent:"friends",confirmIntroduction:true,...data})});
 return {raw,env,find,invite};
}
test("default same agent, explicit outside only, no paid search or broad bypass",async t=>{
 const {raw,find}=await fixture(t);
 const a=await find();assert.equal(a.status,200,await a.clone().text());const own=await a.json();assert.deepEqual(own.matches.map(x=>x.id),[same]);assert.equal(own.creditsUsed,0);
 assert.equal((await find({pool:"explore"},"network-search-fixture-00002")).status,400);
 assert.equal((await find({pool:"cross_agent"},"network-search-fixture-00003")).status,400);
 const b=await find({pool:"cross_agent",confirmCrossNetwork:true},"network-search-fixture-00004");assert.equal(b.status,200,await b.clone().text());const outside=await b.json();assert.deepEqual(outside.matches.map(x=>x.id),[cross]);assert.equal(outside.outsideSurchargeMinor,200000);assert.equal(outside.creditsUsed,0);
 assert.equal(raw.prepare("SELECT count(*) n FROM wallets WHERE kind='search'").get().n,0);
});
test("request scope immutable, target and consent proof mandatory, suspended agent blocks checkout",async t=>{
 const {raw,env,find,invite}=await fixture(t);
 const result=await(await find({pool:"cross_agent",confirmCrossNetwork:true})).json();
 const p={searchReceipt:result.searchReceipt,searchPool:"cross_agent"};
 assert.equal((await invite(cross,p)).status,409);assert.equal((await invite(cross)).status,409);assert.equal((await invite(same,{...p,confirmCrossNetwork:true})).status,404);
 const r=await invite(cross,{...p,confirmCrossNetwork:true});assert.equal(r.status,200,await r.clone().text());const accepted=await r.json();
 const scope=raw.prepare("SELECT * FROM staged_agent_network_scopes WHERE connection_id=?").get(accepted.id);assert.equal(scope.requester_agent,"agent-a");assert.equal(scope.recipient_agent,"agent-b");assert.equal(scope.pool,"cross_agent");
 assert.equal(await scopedConnection(env,accepted.id,owner),true);
 assert.throws(()=>raw.prepare("UPDATE referral_credit_members SET agent_id='agent-b' WHERE member_id=?").run(owner),/immutable/);
 assert.throws(()=>raw.prepare("DELETE FROM referral_credit_members WHERE member_id=?").run(owner),/immutable/);
 assert.throws(()=>raw.prepare("INSERT OR REPLACE INTO referral_credit_members(member_id,agent_id) VALUES (?,'agent-b')").run(owner),/immutable/);
 raw.exec("UPDATE referral_credit_agents SET state='suspended' WHERE agent_id='agent-b'");assert.equal(await scopedConnection(env,accepted.id,owner),false);
 const own=await(await find({},"network-search-fixture-00002")).json();
 raw.prepare("UPDATE search_requests SET created_at=datetime('now','-31 minutes') WHERE id=?").run(own.searchReceipt);
 assert.equal((await invite(same,{searchReceipt:own.searchReceipt,searchPool:"own_agent"})).status,404);
});

test("approved recruiter networks can include verified-account pending agents without granting payment privileges",async t=>{
 const {raw,find}=await fixture(t);
 raw.exec(readFileSync(new URL("../database/staged/website-topups.sql",import.meta.url),"utf8"));
 raw.exec(readFileSync(new URL("../database/staged/website-agent-recruiter-network-eligibility.sql",import.meta.url),"utf8"));
 raw.exec("UPDATE members SET status='pending',adult_assurance_status='unverified' WHERE id='agent-a'");
 assert.equal(raw.prepare("SELECT count(*) n FROM website_verified_credit_agents WHERE agent_id='agent-a'").get().n,0);
 const own=await find();
 assert.equal(own.status,200,await own.clone().text());
 assert.deepEqual((await own.json()).matches.map(x=>x.id),[same]);
 assert.equal(raw.prepare("SELECT status FROM members WHERE id='agent-a'").get().status,"pending");
 raw.exec("UPDATE members SET adult_assurance_status='failed' WHERE id='agent-a'");
 assert.equal(raw.prepare("SELECT count(*) n FROM staged_agent_network_assignments WHERE agent_id='agent-a'").get().n,0);
});

test("gender preference filters both same-agent and cross-agent searches without bypassing age, scope or receipt replay",async t=>{
 const {raw,find}=await fixture(t);
 raw.prepare("UPDATE member_profiles SET gender='female' WHERE member_id=?").run(same);
 raw.prepare("UPDATE member_profiles SET gender='male' WHERE member_id=?").run(cross);
 const own=await find({gender:"female"});
 assert.equal(own.status,200,await own.clone().text());
 assert.deepEqual((await own.json()).matches.map(x=>x.id),[same]);
 assert.equal((await find({gender:"male"})).status,409);
 assert.equal((await find({gender:"unknown"},"network-search-fixture-invalid")).status,400);
 const outside=await find({gender:"male",pool:"cross_agent",confirmCrossNetwork:true},"network-search-fixture-gender-male");
 assert.deepEqual((await outside.json()).matches.map(x=>x.id),[cross]);
 const none=await find({gender:"female",pool:"cross_agent",confirmCrossNetwork:true},"network-search-fixture-gender-none");
 assert.deepEqual((await none.json()).matches,[]);
});
