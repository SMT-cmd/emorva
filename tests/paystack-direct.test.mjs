import {test} from "node:test";
import assert from "node:assert/strict";
import {createHmac} from "node:crypto";
import {paystackAvailable,initializePaystack,verifyPaystack,assertPaystackCapture,verifiedPaystackEvent,verifyPaystackSubaccount,paystackTransactionId,listPaystackBanks} from "../functions/_lib/paystack-direct.js";
const env={EMORVA_PAYSTACK_ENABLED:"approved",EMORVA_PAYSTACK_MERCHANT_ID:"2159180",EMORVA_PAYSTACK_SECRET_KEY:"rk_live_fixture_only_0000000000000000000000",EMORVA_PAYSTACK_WEBHOOK_SECRET:"whsec_fixture_only_00000000000000000000000000"};
const now=Date.now(),ref="emorva-direct-intro-123456789",amount=700000;
const split={type:"flat",bearer_type:"account",subaccounts:[{subaccount:"ACCT_fixtureA",share:250000},{subaccount:"ACCT_fixtureB",share:250000}]};
const email="fixture@example.invalid",params={reference:ref,amount,email,callbackUrl:"https://emorva.afrinethub.com.ng/intro-payment-return",split};
const good={domain:"live",currency:"NGN",amount,reference:ref,status:"success",id:"18446744073709551615",paid_at:new Date(now-1000).toISOString(),fees:10000,split};
test("direct initialization sends exact flat split to own Paystack key, Crown omits split",async()=>{
 const fetcher=async(url,o)=>{
  assert.equal(url,"https://api.paystack.co/transaction/initialize");assert.equal(o.redirect,"manual");
  assert.equal(o.headers.authorization,"Bearer "+env.EMORVA_PAYSTACK_SECRET_KEY);
  const b=JSON.parse(o.body);assert.equal(b.reference,ref);assert.equal(b.amount,amount);assert.equal(b.currency,"NGN");
  assert.deepEqual(b.split,split);return Response.json({status:true,data:{reference:ref,authorization_url:"https://checkout.paystack.com/abcdef123"}});
 };
 assert.deepEqual(await initializePaystack(env,params,fetcher),{checkoutUrl:"https://checkout.paystack.com/abcdef123",reference:ref});
 await initializePaystack(env,{...params,split:null,callbackUrl:"https://emorva.afrinethub.com.ng/crown"},async(u,o)=>{
  assert.equal(JSON.parse(o.body).split,undefined);return Response.json({status:true,data:{reference:ref,authorization_url:"https://checkout.paystack.com/abcdef123"}});
 });
});
test("merchant and live-only gate, external redirects and restricted scope failure closed",async()=>{
 for(const bad of [{EMORVA_PAYSTACK_MERCHANT_ID:"1987832"},{EMORVA_PAYSTACK_SECRET_KEY:"rk_test_fixture_only_0000000000000000000000"},{EMORVA_PAYSTACK_ENABLED:"off"}]){
  assert.equal(paystackAvailable({...env,...bad}),false);await assert.rejects(initializePaystack({...env,...bad},params,()=>{throw Error("NO FETCH")}));
 }
 await assert.rejects(initializePaystack(env,{...params,callbackUrl:"https://globalwebstores.com/crown"},()=>{throw Error("NO FETCH")}));
 await assert.rejects(initializePaystack(env,params,async()=>Response.json({status:true,data:{reference:ref,authorization_url:"https://evil.invalid/abcdef123"}})));
 await assert.rejects(initializePaystack(env,params,async()=>new Response("Forbidden",{status:403})));
});
test("verified capture exact identity and allocation; never claim settlement",()=>{
 const p=assertPaystackCapture(good,{reference:ref,amount,split,createdMs:now-2000,now});assert.equal(p.transactionId,"18446744073709551615");
 for(const change of [{domain:"test"},{status:"pending"},{reference:"other"},{amount:amount-1},{currency:"USD"},{id:2**60},{id:"18446744073709551616"},{paid_at:null},{integration:1},{fees:-1},{split:{...split,subaccounts:[{subaccount:"ACCT_fixtureA",share:250001},{subaccount:"ACCT_fixtureB",share:250000}]}}]){
  assert.throws(()=>assertPaystackCapture({...good,...change},{reference:ref,amount,split,createdMs:now-2000,now}));
 }
 assert.throws(()=>assertPaystackCapture(good,{reference:ref,amount,split:null,now}));
 assert.doesNotThrow(()=>assertPaystackCapture({...good,split:{}},{reference:ref,amount,split:null,now}));
 assert.throws(()=>paystackTransactionId(0));
});
test("webhook whsec timestamp/multiple signatures and no downgrade; legacy only full sk key",async()=>{
 const body=JSON.stringify({event:"charge.success",data:good}),t=String(Math.floor(now/1000));
 const mac=(secret,value)=>createHmac("sha512",secret).update(value).digest("hex");
 const h="t="+t+",v1=whk_decoy:"+"0".repeat(128)+",v1=whk_fixture:"+mac(env.EMORVA_PAYSTACK_WEBHOOK_SECRET,t+"."+body);
 const r=(headers,b=body)=>new Request("https://emorva.afrinethub.com.ng/api/paystack-events",{method:"POST",body:b,headers});
 assert.equal((await verifiedPaystackEvent(env,r({"paystack-signature":h}),now)).event,"charge.success");
 await assert.rejects(verifiedPaystackEvent(env,r({"paystack-signature":h},body+" "),now));
 await assert.rejects(verifiedPaystackEvent(env,r({"paystack-signature":h}),now+301000));
 const legacy={...env,EMORVA_PAYSTACK_SECRET_KEY:"sk_live_fixture_000000000000000000000000"};
 const legacyHash=mac(legacy.EMORVA_PAYSTACK_SECRET_KEY,body);
 await assert.rejects(verifiedPaystackEvent(legacy,r({"x-paystack-signature":legacyHash}),now));
 assert.equal((await verifiedPaystackEvent({...legacy,EMORVA_PAYSTACK_WEBHOOK_SECRET:""},r({"x-paystack-signature":legacyHash}),now)).event,"charge.success");
 await assert.rejects(verifiedPaystackEvent({...env,EMORVA_PAYSTACK_WEBHOOK_SECRET:""},r({"x-paystack-signature":mac(env.EMORVA_PAYSTACK_SECRET_KEY,body)}),now));
});
test("verified subaccount live own merchant and active identity; verify still drains disabled",async()=>{
 const d={domain:"live",integration:2159180,managed_by_integration:2159180,subaccount_code:"ACCT_fixtureA",active:true,is_verified:true,currency:"NGN"};
 const f=v=>async()=>Response.json({status:true,data:v});
 assert.equal(await verifyPaystackSubaccount(env,d.subaccount_code,f(d)),true);
 for(const x of [{domain:"test"},{integration:1},{active:false},{is_verified:false},{currency:"USD"}])assert.equal(await verifyPaystackSubaccount(env,d.subaccount_code,f({...d,...x})),false);
 assert.equal((await verifyPaystack({...env,EMORVA_PAYSTACK_ENABLED:"off"},ref,f(good))).status,"success");
});

test("Paystack bank setup rejects redirects without forwarding credentials",async()=>{
 let calls=0;
 await assert.rejects(listPaystackBanks(env,async(url,o)=>{
  calls++;assert.equal(o.redirect,"manual");assert.equal(new URL(url).origin,"https://api.paystack.co");
  return Response.redirect("https://unexpected.example/private",307);
 }));
 assert.equal(calls,1);
 const result=await listPaystackBanks(env,async()=>Response.json({status:true,data:[{code:"999",name:"Fixture Bank",active:true}]}));
 assert.deepEqual(result,[{code:"999",name:"Fixture Bank"}]);
});
