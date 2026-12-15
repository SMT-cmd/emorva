import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash,createHmac} from "node:crypto";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {onRequestPost} from "../functions/api/cash-wallet-test.js";

const origin="https://emorva-wallet-test-fixture.pages.dev";
const merchantScope="emorva-test-fixture";
const fixtureKey="whsec_synthetic-wallet-key";
const fixtureKid="whk_wallet_fixture";
const session="a".repeat(64);
const sessionB="b".repeat(64);
const cookie=(t)=>"__Host-emorva-email="+t;

test("dormant hosted wallet flow verifies real synthetic website session and authenticates exact provider success once",async t=>{
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 db.exec(readFileSync(new URL("./fixtures/cash-wallet-test.sql",import.meta.url),"utf8"));
 db.exec(`CREATE TABLE members(id TEXT PRIMARY KEY, status TEXT, adult_assurance_status TEXT);
 CREATE TABLE email_web_sessions(token_hash TEXT,member_id TEXT,expires_at INTEGER);
 INSERT INTO members VALUES ('member-a','active','passed'),('member-b','active','passed');
 INSERT INTO wallet_cash_test_customer VALUES ('member-a','emorva-test-fixture','CUS-test-a');`);
 const future=Math.floor(Date.now()/1000)+3600;
 for(const [s,m] of [[session,"member-a"],[sessionB,"member-b"]])
  db.prepare("INSERT INTO email_web_sessions VALUES(?,?,?)").run(createHash("sha256").update(s).digest("hex"),m,future);
 const dbBinding={prepare:(sql)=>({bind:(...args)=>{
  const stmt=db.prepare(sql);
  return {first:()=>stmt.get(...args),run:()=>({meta:{changes:Number(stmt.run(...args).changes)}})};
 }})};
 const captured=[];
 let verified=null,verifyCalls=0;
 const env={
  DB:{prepare(){throw Error("Do not query regular DB")}},WALLET_CASH_TEST_DB:dbBinding,
  EMAIL_SIGNIN_ENABLED:"true",EMORVA_AUTH_URL:"https://syntheticwallet.supabase.co",
  EMORVA_AUTH_PUBLISHABLE_KEY:"sb_publishable_fixture",
  EMORVA_WALLET_TEST_ENABLED:"true",EMORVA_WALLET_TEST_ENV:"isolated",
  EMORVA_WALLET_TEST_ORIGIN:origin,EMORVA_WALLET_TEST_MERCHANT:merchantScope,
  EMORVA_WALLET_TEST_SIGNING_KEYS:JSON.stringify([{kid:fixtureKid,mode:"test",secret:fixtureKey}]),
  WALLET_TEST_TRANSPORT:{async fetch(req){
   const u=new URL(req.url);
   assert.equal(u.origin,"https://emorva-wallet-transport.invalid");
   assert.equal(req.headers.get("x-emorva-test-merchant"),merchantScope);
   if(u.pathname==="/initialize"){const b=await req.json();captured.push(b);
    return Response.json({reference:b.reference,domain:"test",merchantScope});}
   verifyCalls++;
   return Response.json(verified);
  }}
 };
 const call=(payload,{auth=session,override={},host=origin,same=true}={})=>onRequestPost({request:new Request(host+"/api/cash-wallet-test",{
  method:"POST",headers:{cookie:cookie(auth),origin:same?host:"https://other.example.test"},body:JSON.stringify(payload)
 }),env:{...env,...override}});
 const status=async(p)=>await(await p).json();
 assert.equal((await call({action:"quote",amountKobo:500000},{override:{EMORVA_WALLET_TEST_ENABLED:"false"}})).status,404);
 assert.equal((await call({action:"quote",amountKobo:500000},{host:"https://emorva.pages.dev"})).status,404);
 assert.equal((await call({action:"quote",amountKobo:500000},{override:{WALLET_CASH_TEST_DB:env.DB}})).status,404);
 assert.equal((await call({action:"quote",amountKobo:500000},{override:{EMORVA_WALLET_TEST_MERCHANT:"getmyresult-test-fixture"}})).status,404);
 assert.equal((await call({action:"quote",amountKobo:500000},{auth:""})).status,401);
 assert.equal((await call({action:"quote",amountKobo:500000},{same:false})).status,403);
 assert.equal((await call({action:"quote",amountKobo:500000,customerCode:"CUS-other"})).status,400);
 const q=await status(call({action:"quote",amountKobo:500000}));
 assert.equal(q.status,"quoted_test_only");
 assert.equal((await call({action:"begin",reference:q.reference},{auth:sessionB})).status,409);
 const provider={reference:q.reference,domain:"test",merchantScope,transactionId:"test-transaction-1",
  customerCode:"CUS-test-a",amountKobo:500000,currency:"NGN",paidMs:Date.now()};
 const event=async(e,p,bad=false)=>{
  const body=JSON.stringify({event:e,data:p}),ts=Math.floor(Date.now()/1000);
  const mac=createHmac("sha512",fixtureKey).update(ts+"."+body).digest("hex");
  return onRequestPost({request:new Request(origin+"/api/cash-wallet-test?action=event",{method:"POST",body,
   headers:{"paystack-signature":`t=${ts},v1=${fixtureKid}:${bad?"0".repeat(128):mac}`}}),env});
 };
 verified={...provider,kind:"success"};
 assert.equal((await event("charge.success",provider,true)).status,401);
 assert.equal((await status(event("charge.success",provider))).status,"ignored");
 assert.equal(verifyCalls,0);
 assert.equal((await status(call({action:"begin",reference:q.reference}))).status,"initialized_test_only");
 assert.deepEqual(captured,[{reference:q.reference,amountKobo:500000,currency:"NGN",customerCode:"CUS-test-a"}]);
 verified={...verified,amountKobo:499900};
 assert.equal((await event("charge.success",provider)).status,409);
 verified={...provider,kind:"success"};
 assert.equal((await status(event("charge.success",provider))).status,"recorded_pending");
 assert.equal((await status(event("charge.success",provider))).status,"already_recorded");
 assert.equal(db.prepare("SELECT count(*) n FROM wallet_cash_test_receipt").get().n,1);
 assert.equal(db.prepare("SELECT cash_pending_kobo n FROM wallet_cash_test_pending").get().n,500000);
 const refund={...provider,isFullReversal:true,eventIdentity:"refund-fixture-1"};
 verified={...refund,kind:"refund"};
 assert.equal((await status(event("refund.processed",refund))).status,"held");
 assert.equal(db.prepare("SELECT count(*) n FROM wallet_cash_test_pending").get().n,0);
 assert.equal(db.prepare("SELECT count(*) n FROM wallet_cash_test_receipt").get().n,1);
});
