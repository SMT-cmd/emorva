import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import {onRequestGet} from "../functions/api/connection-receipt.js";
import {issueHandoff,redeemHandoff,webCookie} from "../functions/_lib/telegram-web-session.js";
import {boot,person,prepare} from "./helpers/website-fixture.js";

test("receipt route is default-off, cookie-authorized, payer-only and read-only",async()=>{
 const {raw,env,flow}=boot();
 try{
  raw.exec(readFileSync(new URL("../database/staged/telegram-web-session.sql",import.meta.url),"utf8"));
  await prepare(raw,flow);
  raw.exec("UPDATE members SET telegram_user_id='10102' WHERE id='ada'");
  const connection=await flow.request(person("ada"),{recipientId:"tunde",intent:"fwb"});
  await flow.decide(person("tunde"),connection.id,"accept");
  const config={...env,TELEGRAM_WEB_SIGNIN_ENABLED:"true",TELEGRAM_BOT_TOKEN:"test-only"};
  async function signIn(telegramId){
   const {code,pin}=await issueHandoff(config,telegramId);
   return webCookie(await redeemHandoff(config,code,pin)).split(";")[0];
  }
  const payer=await signIn("10102"),recipient=await signIn("10101");
  const call=(headers={},enable="true",query="id="+encodeURIComponent(connection.id))=>onRequestGet({
   request:new Request("https://example.test/api/connection-receipt?"+query,{headers}),
   env:{...config,WEBSITE_CREDIT_RECEIPTS_ENABLED:enable}
  });
  assert.equal((await call({Cookie:payer},"")).status,404);
  assert.equal((await call({Authorization:"tma not-a-website-session",Cookie:payer})).status,401);
  assert.equal((await call()).status,401);
  assert.equal((await call({Cookie:recipient})).status,404);
  const snapshot=()=>["members","wallets","monthly_search_grants","ledger_entries","staged_web_connection_spends"].map(name=>raw.prepare("SELECT count(*) AS count FROM "+name).get().count);
  const before=snapshot();
  const response=await call({Cookie:payer});
  assert.equal(response.status,200);
  assert.match(response.headers.get("cache-control"),/private.*no-store/);
  assert.equal(response.headers.get("cross-origin-resource-policy"),"same-origin");
  assert.deepEqual(await response.json(),{state:"not_charged",receipt:null});
  assert.deepEqual(snapshot(),before);
  raw.exec("INSERT INTO referral_credit_allocations(id,lot_id,agent_id,recipient_id,sale_reference,units) VALUES ('alloc','lot','agent','ada','TEST-RECEIPT',6500)");
  const {quoteId}=await flow.quote(person("ada"),connection.id);
  const settled=await flow.settle(person("ada"),{connectionId:connection.id,quoteId});
  const body=await (await call({Cookie:payer})).json();
  assert.deepEqual(body,{state:"charged",receipt:settled.receipt});
  assert.deepEqual(Object.keys(body.receipt).sort(),["chargedAt","id","units"]);
  assert.deepEqual(await (await call({Cookie:payer},"true","history=1")).json(),{items:[body]});
  assert.deepEqual(await (await call({Cookie:recipient},"true","history=1")).json(),{items:[]});
 }finally{raw.close();}
});
