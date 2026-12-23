import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {CROWN_ORIGIN,CROWN_EVENTS,crownSign,startCrownOrder,receiveCrownOutcome,
  liveLeaderboard,liveCrownConfig} from "../functions/_lib/crown-build-wave.js";
import {onRequestGet as crownApi} from "../functions/api/crown.js";

const schema=readFileSync(new URL("../database/staged/crown-build-wave-live.sql",import.meta.url),"utf8");
const close=Date.UTC(2030,0,1), open=close-86400000, create=close-120000, paid=close-30000, delivered=close+90000;
const round={id:"round",opens_ms:open,closes_ms:close};
const callback="test-callback-fixture-appsecret-0123456789", api="test-api-fixture-appsecret-0123456789";
const rules="Fixture: free to enter. Two to 1,000 votes at ₦50. Organizer funds the prize. No prize for supporters.";
const digest=createHash("sha256").update(rules).digest("hex");
const purchaseId="c1fa1d17-faae-4be0-9d2f-53955db25c1c", orderId="a12e6503-402c-49b2-b50c-17ed4d803d3f";
const buyer={id:"member-1",status:"active"}, body={slug:"contestant",votes:2,purchaseId,email:"receipt@example.com",rulesDigest:digest,acceptRules:true};
const defaultEnv={CROWN_BW_PROVIDER:"kora",CROWN_BW_ACCOUNT:"test-account",CROWN_BW_MERCHANT:"test-merchant",
  CROWN_BW_CALLBACK:callback,CROWN_BW_API:api,CROWN_BW_PUBLIC:"approved",CROWN_BW_COLLECTION:"approved",
  CROWN_BW_PROVIDER_APPROVAL:"approved",CROWN_BW_OWNER_RULES:"approved",CROWN_BW_RULES_SHA256:digest};
const defaultOutcome={project:"crown",provider:"kora",account:"test-account",merchant:"test-merchant",sku:"crown_votes",
  reference:"crown-"+purchaseId,orderId,currency:"NGN",environment:"live",amountMinor:10000,
  status:"success",verified:true,attempt:"BW-"+purchaseId,paidAtMs:paid,verifiedAtMs:delivered};
function fixture(t,{enabled=1}={}){
  const sqlite=new DatabaseSync(":memory:");t.after(()=>sqlite.close());sqlite.exec(schema);
  sqlite.prepare("INSERT INTO crown_rounds VALUES(?,?,?,?)").run(round.id,open,close,enabled);
  sqlite.prepare("INSERT INTO crown_entries VALUES(?,?,?,?,?,?,?,NULL)").run(round.id,body.slug,"entrant","Contestant","photo.jpg",open,open);
  sqlite.prepare("INSERT INTO crown_live_rules VALUES(?,?,?,?,?,?)").run(round.id,rules,digest,open,close,open-1000);
  const db={prepare(q){const stmt=sqlite.prepare(q);return {bind(...a){return {
    first:async()=>stmt.get(...a),all:async()=>({results:stmt.all(...a)}),run:async()=>({meta:stmt.run(...a)}),
  }}}}};
  const env={...defaultEnv,CROWN_BUILD_WAVE_DB:db};
  const call=async (overrides={})=>startCrownOrder({env,origin:CROWN_ORIGIN,round,member:buyer,body,now:create,
    fetcher:async(url,req)=>{
      assert.equal(url,"https://buildwave.slttradehub.trade/v1/orders");
      assert.equal(req.headers["x-signature"],await crownSign(api,["crown",create,"POST","/v1/orders",req.body].join("\n")));
      assert.deepEqual(JSON.parse(req.body),{project:"crown",reference:"crown-"+purchaseId,sku:"crown_votes",
        amountMinor:10000,name:"Crown supporter",email:"receipt@example.com",currency:"NGN",environment:"live"});
      return Response.json({orderId,checkoutUrl:"https://buildwave.slttradehub.trade/open/"+"a".repeat(72)});
    },...overrides});
  const prefix=CROWN_ORIGIN+CROWN_EVENTS;
  const deliver=async(changes={},v=1,opts={})=>{
    const raw=JSON.stringify({...defaultOutcome,version:v,eventId:"bw-"+v,...changes});
    const time=opts.time??delivered;
    const signature=await crownSign(callback,["crown",time,"POST",CROWN_EVENTS,raw].join("\n"));
    return receiveCrownOutcome({env:opts.env??env,now:delivered,request:new Request(opts.url??prefix,{
      method:"POST",headers:{"x-time":String(time),"x-project":"crown","x-signature":opts.signature??signature},
      body:opts.body??raw,
    })});
  };
  return {env,db,sqlite,call,deliver,votes:async()=>(await liveLeaderboard(db,round.id))[0].votes,
    state:()=>sqlite.prepare("SELECT state,paid_ms,reversed_ms,version FROM crown_live_orders").get()};
}
test("production Crown and any preview binding stay unavailable by default",async t=>{
  const f=fixture(t);
  const closed={...f.env,CROWN_BW_PUBLIC:undefined,CROWN_BW_PROVIDER_APPROVAL:undefined};
  await assert.rejects(f.call({env:closed}),/Voting is closed/);
  const response=await crownApi({env:closed,request:new Request(CROWN_ORIGIN+"/api/crown")});
  assert.deepEqual(await response.json(),{phase:"unavailable",entries:[]});
  assert.equal(liveCrownConfig({...f.env,CROWN_PREVIEW_DB:f.db},CROWN_ORIGIN),null);
  assert.equal(liveCrownConfig(f.env,"https://emorva.pages.dev"),null);
});
test("approval and exact published rules gate a signed order; one vote or a new buyer cannot reuse it",async t=>{
  const f=fixture(t);
  const mustNotFetch=()=>{throw Error("unexpected Build Wave call")};
  for (const name of ["CROWN_BW_PROVIDER_APPROVAL","CROWN_BW_OWNER_RULES","CROWN_BW_COLLECTION"])
    await assert.rejects(f.call({env:{...f.env,[name]:undefined},fetcher:mustNotFetch}),/Voting is closed/);
  await assert.rejects(f.call({body:{...body,acceptRules:false},fetcher:mustNotFetch}),/published rules/);
  await assert.rejects(f.call({env:{...f.env,CROWN_BW_RULES_SHA256:"a".repeat(64)},fetcher:mustNotFetch}),/published rules/);
  await assert.rejects(f.call({body:{...body,votes:1},fetcher:mustNotFetch}),/2 to 1,000/);
  await assert.rejects(f.call({body:{...body,votes:1001},fetcher:mustNotFetch}),/2 to 1,000/);
  await assert.rejects(f.call({member:null,fetcher:mustNotFetch}),/Sign in/);
  await f.call(); await f.call();
  await assert.rejects(f.call({member:{...buyer,id:"other"},fetcher:mustNotFetch}),/existing order/);
  assert.equal(f.sqlite.prepare("SELECT count(*) count FROM crown_live_orders").get().count,1);
  assert.equal(await f.votes(),0);
});
test("server-verified in-window payment counts once even when its callback arrives after closing; signed refund reverses",async t=>{
  const f=fixture(t); await f.call();
  const noCollect={...f.env,CROWN_BW_PUBLIC:undefined,CROWN_BW_COLLECTION:undefined,CROWN_BW_PROVIDER_APPROVAL:undefined};
  const [a,b]=await Promise.all([f.deliver({},1,{env:noCollect}),f.deliver({},1,{env:noCollect})]);
  assert.equal(a.headers.get("x-ack"),await crownSign(callback,"ack:bw-1"));
  assert.equal(b.headers.get("x-ack"),a.headers.get("x-ack"));
  assert.equal(f.state().paid_ms,paid);
  assert.equal(await f.votes(),2);
  await assert.rejects(f.deliver({status:"refunded",attempt:"BW-"+orderId},3,{env:noCollect}),/Unmatched refund attempt/);
  await f.deliver({status:"refunded",paidAtMs:null},3,{env:noCollect});
  await f.deliver({},2,{env:noCollect});
  await f.deliver({},4,{env:noCollect});
  assert.equal(f.state().state,"refunded");
  assert.equal(f.state().reversed_ms,delivered);
  assert.equal(await f.votes(),0);
});
for(const [label,bad] of Object.entries({
  "missing time":{paidAtMs:null},"missing verifier time":{verifiedAtMs:null},
  "exactly at close":{paidAtMs:close},"before order":{paidAtMs:create-1},
  "paid after reported verification":{verifiedAtMs:paid-1},"implausible future verifier":{verifiedAtMs:delivered+60001},
})){
  test(label+" is held for review and cannot grant votes",async t=>{
    const f=fixture(t);await f.call();await f.deliver(bad);
    assert.equal(f.state().state,"review");assert.equal(await f.votes(),0);
  });
}
test("an admin date change cannot extend the payment window of a previous order",async t=>{
  const f=fixture(t);await f.call();
  f.sqlite.prepare("UPDATE crown_rounds SET closes_ms=?").run(close+86400000);
  await f.deliver({paidAtMs:close+15});
  assert.equal(f.state().state,"review");assert.equal(await f.votes(),0);
});
test("wrong receiver, signature, age, amount, provider identity and order cannot affect votes",async t=>{
  const f=fixture(t);await f.call();
  for(const delta of [{merchant:"other"},{account:"other"},{provider:"paystack"},{amountMinor:15000},
    {orderId:purchaseId},{verified:false},{environment:"test"},{currency:"USD"},{sku:"emv"}])
    await assert.rejects(f.deliver(delta),/Unmatched/);
  await assert.rejects(f.deliver({},1,{signature:"0".repeat(64)}),/Unmatched/);
  await assert.rejects(f.deliver({},1,{time:delivered-60001}),/Unmatched/);
  await assert.rejects(f.deliver({},1,{url:CROWN_ORIGIN+CROWN_EVENTS+"?copy=1"}),/Not found/);
  await assert.rejects(f.deliver({},1,{body:"{}"}),/Unmatched/);
  assert.equal(await f.votes(),0);
});
test("refunded before success remains refunded; a withdrawn entrant cannot gain votes",async t=>{
  const a=fixture(t); await a.call(); await a.deliver({status:"refunded"},2);await a.deliver({},1);
  assert.equal(a.state().state,"refunded");assert.equal(await a.votes(),0);
  const b=fixture(t);await b.call();b.sqlite.prepare("UPDATE crown_entries SET withdrawn_ms=?").run(paid+1000);
  await b.deliver();assert.equal(b.state().state,"review");
  assert.deepEqual(await liveLeaderboard(b.db,round.id),[]);
});
