import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {boot} from "./helpers/website-fixture.js";
import {issueHandoff,redeemHandoff,webCookie} from "../functions/_lib/telegram-web-session.js";
import {onRequestGet,onRequestPost} from "../functions/api/founder-cash-pricing.js";
import {approvedCashPrice} from "../functions/_lib/intro-cash-pricing.js";
const origin="https://preview.example.test",path="/api/founder-cash-pricing";
test("only founder may save draft, no activation, retries idempotent, immutable versions and exact allocations",async t=>{
 const {raw,env}=boot();t.after(()=>raw.close());
 for(const migration of ["telegram-web-session","website-cash-pricing"])raw.exec(readFileSync(new URL("../database/staged/"+migration+".sql",import.meta.url),"utf8"));
 raw.exec("INSERT INTO members(id,telegram_user_id,status,adult_assurance_status) VALUES('owner','10101','active','passed'),('other','10102','active','passed'); INSERT INTO staged_founder_roles(member_id) VALUES('owner');");
 Object.assign(env,{TELEGRAM_WEB_SIGNIN_ENABLED:"true",TELEGRAM_BOT_TOKEN:"synthetic",FOUNDER_TELEGRAM_SIGNIN_ENABLED:"true",FOUNDER_TELEGRAM_USER_ID:"10101",EMORVA_CASH_PRICING_DRAFTS_ENABLED:"true"});
 const cookies={};
 for(const [member,id] of [["owner","10101"],["other","10102"]]){const {code,pin}=await issueHandoff(env,id);cookies[member]=webCookie(await redeemHandoff(env,code,pin)).split(";")[0];}
 const get=(member="owner")=>onRequestGet({env,request:new Request(origin+path,{headers:member?{cookie:cookies[member]}:{}})});
 const post=(member,body,site=origin)=>onRequestPost({env,request:new Request(origin+path,{method:"POST",headers:{origin:site,"content-type":"application/json",...(member?{cookie:cookies[member]}:{})},body:JSON.stringify(body)})});
 const draft={action:"saveDraft",id:crypto.randomUUID(),intents:["friends","gym"],sameTotalMinor:500000,sameAgentMinor:400000,crossTotalMinor:700000,crossRequesterMinor:250000,crossRecipientMinor:250000};
 env.EMORVA_CASH_PRICING_DRAFTS_ENABLED="";
 assert.equal((await get()).status,404);env.EMORVA_CASH_PRICING_DRAFTS_ENABLED="true";
 assert.equal((await get(null)).status,401);assert.equal((await get("other")).status,401);
 assert.equal((await post("other",draft)).status,401);assert.equal((await post("owner",draft,"https://evil.invalid")).status,403);
 for(const invalid of [{sameAgentMinor:500000},{crossRecipientMinor:450000},{crossTotalMinor:400000},{crossRequesterMinor:1.5},{crossRequesterMinor:"250000"},{intents:["fwb"]},{intents:["friends","friends"]},{action:"activate"}]){
  assert.equal((await post("owner",{...draft,...invalid})).status,400);
 }
 const a=await post("owner",draft);assert.equal(a.status,200);const saved=await a.json();assert.equal(saved.activated,false);
 assert.deepEqual(await (await post("owner",draft)).json(),saved);
 assert.equal((await post("owner",{...draft,sameTotalMinor:600000})).status,409);
 const d=await (await get()).json();assert.equal(d.versions.length,1);assert.equal(d.externallySelectedVersion,null);
 const cross={intent_id:"friends",requester_agent:"a",recipient_agent:"b"};
 assert.equal(await approvedCashPrice(env,cross),null);
 // External approval switch is manually supplied by the test, never the owner API.
 env.EMORVA_BW_INTRO_APPROVED_PRICE_VERSION=draft.id;
 assert.deepEqual(await approvedCashPrice(env,cross),{pricingVersion:draft.id,splitKind:"cross_agent",amount:700000,requesterAgentAmountMinor:250000,recipientAgentAmountMinor:250000,platformAmountMinor:200000});
 assert.deepEqual(await approvedCashPrice(env,{...cross,recipient_agent:"a"}),{pricingVersion:draft.id,splitKind:"same_agent",amount:500000,requesterAgentAmountMinor:400000,recipientAgentAmountMinor:0,platformAmountMinor:100000});
 assert.equal(await approvedCashPrice(env,{...cross,intent_id:"marriage"}),null);
 assert.equal((await post("owner",{...draft,id:crypto.randomUUID(),crossTotalMinor:800000})).status,200);
 assert.equal((await approvedCashPrice(env,cross)).amount,700000);
 assert.throws(()=>raw.exec("UPDATE staged_intro_cash_pricing_versions SET same_total_minor=900000"),/immutable/);
 assert.throws(()=>raw.exec("DELETE FROM staged_intro_cash_pricing_versions"),/immutable/);
});
