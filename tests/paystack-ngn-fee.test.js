import test from "node:test";
import assert from "node:assert/strict";
import {createHmac} from "node:crypto";
import {quotePaystackLocalFee,reviewedPaystackCheckoutFee} from "../functions/_lib/paystack-ngn-fee.js";
import {authenticatePaystackSignedEvent} from "../functions/_lib/direct-payment-draft.js";
const c={policy:"paystack_ngn_local_v1",channel:"bank_transfer",currency:"NGN",collectionMode:"provider_auto",dashboardPassFees:true,merchantId:"merchant-approved"};
test("integer kobo standard pricing waives fixed fee below threshold and caps at ₦2,000",()=>{
 const q=(base)=>quotePaystackLocalFee(base,c);
 for(const [base,fee] of [[1000,16],[100000,1523],[500000,17767],[600000,19290],[15000000,200000]]){
  const a=q(base);
  assert.equal(a.processingFeeKobo,fee,base);
  assert.equal(a.totalKobo,base+fee);
  assert.equal(a.initializeKobo,base);
 }
 assert.equal(q(246249).totalKobo,249999);
 assert.equal(q(246250).totalKobo,260153);
 const a=q(12466666);
 assert.equal(a.processingFeeKobo,200000);
});
test("no double markup, cross-border card, DVA or unsupported fee policy",()=>{
 const q=(config)=>quotePaystackLocalFee(600000,config);
 for(const changed of [{dashboardPassFees:false},{collectionMode:"app_markup"},{currency:"USD"},
  {channel:"card"},{channel:"dedicated_nuban"},{policy:"education"},{collectionMode:null}])
  assert.throws(()=>q({...c,...changed}));
 assert.equal(q({...c,collectionMode:"app_markup",dashboardPassFees:false}).initializeKobo,619290);
 assert.throws(()=>quotePaystackLocalFee(Number.MAX_SAFE_INTEGER,c));
 assert.throws(()=>quotePaystackLocalFee(1.5,c));
});
test("review gate is off by default and cannot cross merchant or fee modes",()=>{
 const review={enabled:true,merchantId:c.merchantId,sandboxFeeEvidence:"verified",policy:c.policy,mode:"live",collectionMode:c.collectionMode};
 for(const r of [null,{...review,merchantId:"other"},{...review,mode:"test"},{...review,collectionMode:"app_markup"},{...review,enabled:false}])
  assert.throws(()=>reviewedPaystackCheckoutFee({baseKobo:500000,config:c,mode:"live",merchantReview:r}));
 assert.equal(reviewedPaystackCheckoutFee({baseKobo:500000,config:c,mode:"live",merchantReview:review}).initializeKobo,500000);
});
test("provider webhook key and signed event must match the expected merchant mode",async()=>{
 const key={kid:"whk_same",secret:"whsec_fixture",mode:"live",merchantId:c.merchantId};
 const t=1797337000;
 const raw=Buffer.from(JSON.stringify({event:"charge.success",data:{domain:"live"}}));
 const mac=createHmac("sha512",key.secret).update(t+".").update(raw).digest("hex");
 const header="t="+t+",v1="+key.kid+":"+mac;
 assert.equal(await authenticatePaystackSignedEvent(raw,header,[key],t,"test"),null);
 assert.equal(await authenticatePaystackSignedEvent(raw,header,[{...key,mode:"test"}],t,"test"),null);
 assert.equal(await authenticatePaystackSignedEvent(raw,header,[key],t,"live","unrelated-account"),null);
 assert.equal((await authenticatePaystackSignedEvent(raw,header,[key],t,"live",c.merchantId)).data.domain,"live");
});
