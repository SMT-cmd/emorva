import test from "node:test";
import assert from "node:assert/strict";
import {createHash,createHmac} from "node:crypto";
import {createPaystackServiceTransport} from "../functions/_lib/paystack-service-transport.js";
import {quotePaystackLocalFee} from "../functions/_lib/paystack-ngn-fee.js";
const credential={kind:"restricted",mode:"test",merchantId:"8765",value:"rk_test_"+"mock".repeat(7)};
const hash=value=>createHash("sha256").update(value).digest("hex");
const config={enabled:true,mode:"test",merchantId:credential.merchantId,boundCredentialKind:credential.kind,boundCredentialFingerprint:hash(credential.value),timeoutMs:120};
const attempt={merchantId:config.merchantId,mode:"test",operationId:"quote-1234",reference:"EMORVA-TEST-abcdefghij1234567890",email:"sample@merchant.test",
 pricing:quotePaystackLocalFee(600000,{policy:"paystack_ngn_local_v1",currency:"NGN",channel:"bank_transfer",
 collectionMode:"provider_auto",dashboardPassFees:true}),
 recipients:[{subaccount:"ACCT_example001",share:250000},{subaccount:"ACCT_example002",share:250000}],platformFeeKobo:100000};
function store(){
 const keys=new Map();
 const keyFor=v=>v.merchantId+":"+v.mode+":"+v.operationId;
 return {async claim(v){
   const key=keyFor(v),found=keys.get(key);
   if(found)return found;
   keys.set(key,{state:"in_flight",fingerprint:v.fingerprint,reference:v.reference});
   return {...v,state:"claimed"};
 },async recordStarted(v,url){keys.set(keyFor(v),{fingerprint:v.fingerprint,reference:v.reference,state:"started",url});}};
}
const paid=()=>Response.json({status:true,data:{reference:attempt.reference,domain:"test",currency:"NGN",id:144,
 status:"success",amount:619290,fees:19290,requested_amount:600000,channel:"bank_transfer",
 customer:{email:"would-not-leave-transport@x.test"}}});
test("off by default, rejects wrong merchant/mode/key kind/fingerprint",async()=>{
 const http=async()=>{throw new Error("must not fetch");};
 const history=store();
 for(const cfg of [{...config,enabled:false},{...config,boundCredentialKind:"secret"},
  {...config,boundCredentialFingerprint:"0".repeat(64)},{...config,merchantId:"999"},
  {...config,mode:"live"}])
  await assert.rejects(createPaystackServiceTransport({config:cfg,credential,history,http}));
 const live={kind:"restricted",mode:"live",merchantId:"8765",value:"rk_live_"+"mock".repeat(7)};
 await assert.rejects(createPaystackServiceTransport({config:{...config,mode:"live",boundCredentialFingerprint:hash(live.value)},credential:live,history,http}),/disabled/);
 const t=await createPaystackServiceTransport({config,credential,history,http});
 await assert.rejects(t.initialize({...attempt,merchantId:"other"}),/mismatch/);
 await assert.rejects(t.verify({...attempt,mode:"live"}),/mismatch/);
});
test("official initialize and verify with fixed split and one durable provider attempt",async()=>{
 let posts=0,reads=0;
 const http=async req=>{
  assert.equal(req.redirect,"error");
  assert.equal(req.headers.get("authorization"),"Bearer "+credential.value);
  assert.equal(new URL(req.url).origin,"https://api.paystack.co");
  if(req.method==="POST"){
   posts++;
   assert.equal(new URL(req.url).pathname,"/transaction/initialize");
   const b=await req.json();
   assert.equal(b.amount,600000);
   assert.deepEqual(b.channels,["bank_transfer"]);
   assert.deepEqual(b.split,{type:"flat",bearer_type:"account",subaccounts:attempt.recipients});
   return Response.json({status:true,data:{reference:attempt.reference,authorization_url:"https://checkout.paystack.com/mock_token"}});
  }
  reads++;
  assert.equal(new URL(req.url).pathname,"/transaction/verify/"+attempt.reference);
  return paid();
 };
 const t=await createPaystackServiceTransport({config,credential,history:store(),http});
 const [a,b]=await Promise.all([t.initialize(attempt),t.initialize(attempt)]);
 assert.equal(posts,1);
 assert.ok([a,b].some(v=>v.status==="ready"));
 assert.equal((await t.initialize(attempt)).replayed,true);
 const v=await t.verify(attempt);
 assert.equal(v.data.amount,619290);assert.ok(!Object.hasOwn(v.data,"customer"));assert.ok(reads>=1);
 await assert.rejects(t.initialize({...attempt,email:"different@merchant.test"}),/attempt_mismatch/);
 await assert.rejects(t.initialize({...attempt,reference:attempt.reference+"replacement"}),/attempt_mismatch/);
});
test("network ambiguity and untrusted checkout URL fail lookup-only; no repeat initialization",async()=>{
 const history=store();let count=0,reads=0;
 const http=async r=>{
  if(r.method==="POST"){count++;return Response.json({status:true,data:{reference:attempt.reference,authorization_url:"https://checkout.paystack.com.example.test/evil"}})}
  reads++;return new Response(null,{status:404});
 };
 const t=await createPaystackServiceTransport({config,credential,history,http});
 assert.deepEqual(await t.initialize(attempt),{status:"verification_only",observation:{status:"not_found"}});
 assert.deepEqual(await t.initialize(attempt),{status:"verification_only",observation:{status:"not_found"}});
 assert.deepEqual([count,reads],[1,2]);
 const timeout=await createPaystackServiceTransport({config:{...config,timeoutMs:100},credential,history:store(),http:async r=>{
  if(r.method==="POST")return new Promise(()=>{});
  return paid();
 }});
 assert.equal((await timeout.initialize(attempt)).status,"verification_only");
});
test("modern signing default and explicit legacy support only on matching secret",async()=>{
 const def=await createPaystackServiceTransport({config,credential,history:store(),http:async()=>{throw new Error("must not fetch");}});
 const key={kid:"whk_emorva",secret:"whsec_mock_not_a_secret",mode:"test",merchantId:config.merchantId}, t=1797337000;
 const raw=Buffer.from(JSON.stringify({event:"charge.success",data:{domain:"test"}}));
 const mac=(k,prefix)=>createHmac("sha512",k).update(prefix).update(raw).digest("hex");
 const modernHeader="t="+t+",v1="+key.kid+":"+mac(key.secret,t+".");
 assert.equal((await def.authenticate({raw,modernHeader,signingKeys:[key],nowSeconds:t})).event,"charge.success");
 assert.equal(await def.authenticate({raw,modernHeader,signingKeys:[{...key,merchantId:"other"}],nowSeconds:t}),null);
 const legacy={...credential,kind:"secret",value:"sk_test_"+"mock".repeat(7)};
 const legacyHeader=mac(legacy.value,"");
 assert.equal(await def.authenticate({raw,legacyHeader,nowSeconds:t}),null);
 const old=await createPaystackServiceTransport({config:{...config,legacyWebhookExplicit:true,boundCredentialKind:"secret",boundCredentialFingerprint:hash(legacy.value)},
  credential:legacy,history:store(),http:async()=>{throw new Error("must not fetch");}});
 assert.equal((await old.authenticate({raw,legacyHeader,nowSeconds:t})).event,"charge.success");
 assert.equal(await old.authenticate({raw,legacyHeader,modernHeader:"invalid",nowSeconds:t}),null);
});

test("D1-style durable claim: one winner, neither the same operation nor reference may start again",async(t)=>{
 const {DatabaseSync}=await import("node:sqlite");
 const {readFileSync}=await import("node:fs");
 const {createPaystackAttemptHistory}=await import("../functions/_lib/paystack-attempt-history.js");
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 db.exec(readFileSync(new URL("./fixtures/paystack-attempt-history.sql",import.meta.url),"utf8"));
 const d1={prepare(sql){return {bind(...args){const p=db.prepare(sql);return {
  async first(){return p.get(...args)},async run(){return {meta:{changes:p.run(...args).changes}}}
 }}}}};
 const h=createPaystackAttemptHistory(d1);
 const receipt={merchantId:"8765",mode:"test",operationId:"quote-a",reference:"EMORVA-TEST-aabbccddee123",
  fingerprint:"1".repeat(64)};
 const a=await Promise.all([h.claim(receipt),h.claim(receipt)]);
 assert.equal(a.filter(x=>x.state==="claimed").length,1);
 assert.ok(a.some(x=>x.state==="in_flight"));
 assert.equal((await h.claim({...receipt,operationId:"quote-b"})).state,"conflict");
 assert.equal((await h.claim({...receipt,reference:receipt.reference+"replacement"})).reference,receipt.reference);
 assert.throws(()=>db.exec("DELETE FROM emorva_paystack_attempt_history"),/cannot be deleted/);
 await h.recordStarted(receipt,"https://checkout.paystack.com/example1");
 assert.equal((await h.claim(receipt)).state,"started");
 await assert.rejects(h.recordStarted(receipt,"https://checkout.paystack.com/example2"),/not_owned/);
 assert.equal((await h.claim({...receipt,mode:"live"})).state,"claimed");
});
