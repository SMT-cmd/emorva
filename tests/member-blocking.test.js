import {test} from "node:test";
import assert from "node:assert/strict";
import {createHmac} from "node:crypto";
import {readFileSync} from "node:fs";
import {boot} from "./helpers/website-fixture.js";
import {onRequestGet,onRequestPost} from "../functions/api/member-blocking.js";
import {onRequestPost as report} from "../functions/api/member-report.js";

function fixtures(){
 const {raw,env}=boot();
 for(const path of ["staged/telegram-media-consent.sql","staged/member-blocking.sql"])raw.exec(readFileSync(new URL("../database/"+path,import.meta.url),"utf8"));
 env.TELEGRAM_BOT_TOKEN="fixture";env.MEMBER_BLOCKING_ENABLED="true";env.MEMBER_BLOCKING_GUARDS_REQUIRED="true";env.MEMBER_REPORTS_ENABLED="true";env.REPORT_REVIEW_ENABLED="true";
 raw.exec(`INSERT INTO members(id,telegram_user_id,status,adult_assurance_status)
  VALUES('self','101','active','passed'),('peer','102','active','passed'),('another','103','active','passed');`);
 const base="https://example.test";
 function headers(id,origin=base){
  const p=new URLSearchParams({auth_date:String(Math.floor(Date.now()/1000)),user:JSON.stringify({id})});
  const fields=[...p].map(([k,v])=>k+"="+v).sort().join("\n");
  p.set("hash",createHmac("sha256",createHmac("sha256","WebAppData").update("fixture").digest()).update(fields).digest("hex"));
  return {origin,"content-type":"application/json",authorization:"tma "+p.toString()};
 }
 const call=(id,data,origin)=>onRequestPost({env,request:new Request(base+"/api/member-blocking",{method:"POST",headers:headers(id,origin),body:JSON.stringify(data)})});
 const get=id=>onRequestGet({env,request:new Request(base+"/api/member-blocking",{headers:headers(id)})});
 const tell=(id,memberId)=>report({env,request:new Request(base+"/api/member-report",{method:"POST",headers:headers(id),body:JSON.stringify({memberId,kind:"unsafe_behavior"})})});
 return {raw,env,call,get,tell};
}

test("only a member can block or unblock their own eligible interaction; blocked history remains reportable",async()=>{
 const {raw,env,call,get,tell}=fixtures();
 raw.exec(`INSERT INTO introduction_requests(id,requester_id,recipient_id,intent_id,state,expires_at)
 VALUES('known','peer','self','fwb','requested','2030-12-01');`);
 assert.equal((await call(101,{action:"block",memberId:"self"})).status,400);
 assert.equal((await call(103,{action:"block",connectionId:"known"})).status,409);
 assert.equal((await call(101,{action:"block",connectionId:"known"},"https://other.test")).status,403);
 assert.equal((await call(101,{action:"block",connectionId:"known"})).status,200);
 assert.equal((await call(101,{action:"block",connectionId:"known"})).status,200);
 assert.deepEqual((await(await get(101)).json()).items.map(r=>r.memberId),["peer"]);
 assert.deepEqual((await(await get(102)).json()).items,[]);
 assert.equal((await tell(101,"peer")).status,200);
 assert.equal((await tell(102,"self")).status,200);
 await call(102,{action:"unblock",memberId:"self"});
 assert.equal(raw.prepare("SELECT count(*) n FROM member_blocks").get().n,1);
 assert.equal((await call(101,{action:"unblock",memberId:"peer"})).status,200);
 assert.equal(raw.prepare("SELECT count(*) n FROM member_blocks").get().n,0);
 assert.deepEqual({...raw.prepare("SELECT state FROM introduction_requests WHERE id='known'").get()},{state:"cancelled"});
 assert.equal(raw.prepare("SELECT count(*) n FROM member_block_closed_interactions").get().n,1);
 assert.throws(()=>raw.exec("UPDATE introduction_requests SET state='both_accepted' WHERE id='known'"),/unavailable/);
 env.MEMBER_BLOCKING_ENABLED="false";
 assert.equal((await(await get(101)).json()).managed,true);
 assert.equal((await call(101,{action:"block",memberId:"peer"})).status,404);
 env.MEMBER_BLOCKING_GUARDS_REQUIRED="false";
 assert.deepEqual(await(await get(101)).json(),{enabled:false});
 assert.equal((await call(101,{action:"block",memberId:"peer"})).status,404);
});

test("blocking cancels an unpaid quote and queued notices, revokes both media and consent, and preserves the settled receipt",async()=>{
 const {raw,call}=fixtures();
 raw.exec(`INSERT INTO introduction_requests(id,requester_id,recipient_id,intent_id,state,expires_at)
 VALUES('before','self','peer','fwb','pending_payment','2030-12-01'),('after','self','peer','fwb','completed','2030-12-01');
 INSERT INTO staged_web_connection_quotes(id,connection_id,payer_id,required_units,expires_at) VALUES('quote','before','self',5000,'2030-12-01'),('paid-quote','after','self',5000,'2030-12-01');
 INSERT INTO staged_website_outbox(connection_id,member_id,kind) VALUES('before','peer','request'),('after','self','settled');
 INSERT INTO introduction_contact_consents(introduction_id,member_id,channel,encrypted_value,encrypted_iv)
 VALUES('after','peer','phone','fixture-token','fixture-iv');
 INSERT INTO contact_permissions(introduction_id,member_id,channel,encrypted_value,encrypted_iv,explicitly_approved_at)
 VALUES('after','self','telegram','fixture','fixture',datetime('now'));
 INSERT INTO profile_media(id,member_id,media_type) VALUES('asset','peer','photo');
 INSERT INTO staged_telegram_media_grants(connection_id,media_id,recipient_id,scope) VALUES('after','asset','self','mutual');
 DROP TRIGGER staged_web_connection_spend_guard;
 INSERT INTO staged_web_connection_spends(id,quote_id,connection_id,payer_id,units) VALUES('receipt','paid-quote','after','self',5000);`);
 // The fixture seeds a settled receipt without a funding journey. No real spend is performed.
 assert.equal((await call(102,{action:"block",memberId:"self"})).status,200);
 assert.equal(raw.prepare("SELECT state FROM introduction_requests WHERE id='before'").get().state,"cancelled");
 assert.equal(raw.prepare("SELECT state FROM introduction_requests WHERE id='after'").get().state,"completed");
 assert.equal(raw.prepare("SELECT count(*) n FROM staged_website_outbox").get().n,0);
 assert.ok(raw.prepare("SELECT withdrawn_at FROM introduction_contact_consents").get().withdrawn_at);
 assert.ok(raw.prepare("SELECT withdrawn_at FROM contact_permissions").get().withdrawn_at);
 assert.ok(raw.prepare("SELECT revoked_at FROM staged_telegram_media_grants").get().revoked_at);
 assert.throws(()=>raw.exec("INSERT INTO introduction_requests(id,requester_id,recipient_id,intent_id,state,expires_at) VALUES('new','peer','self','fwb','requested','2030-12-01')"),/unavailable/);
 assert.throws(()=>raw.exec("INSERT INTO staged_web_connection_spends(id,quote_id,connection_id,payer_id,units) VALUES('too-late','quote','before','self',5000)"),/unavailable/);
 assert.equal(raw.prepare("SELECT units FROM staged_web_connection_spends WHERE id='receipt'").get().units,5000);
 assert.equal((await call(102,{action:"unblock",memberId:"self"})).status,200);
 assert.throws(()=>raw.exec("UPDATE staged_telegram_media_grants SET revoked_at=NULL"),/unavailable/);
 assert.throws(()=>raw.exec("UPDATE introduction_contact_consents SET withdrawn_at=NULL"),/unavailable/);
 raw.exec("INSERT INTO staged_website_outbox(connection_id,member_id,kind) VALUES('after','self','settled')");
 assert.equal(raw.prepare("SELECT count(*) n FROM staged_website_outbox").get().n,0);
});
