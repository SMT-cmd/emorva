// Test composition only. The synthetic provider key and response URL are never
// sourced from Paystack. All traffic is confined to the explicit fixture binding.
import {createPaystackServiceTransport} from "./paystack-service-transport.js";
import {createPaystackAttemptHistory} from "./paystack-attempt-history.js";
const TRANSPORT_SCOPE="synthetic-fixture-only";
const value="rk_test_"+"synthetic_fixture__".replaceAll("_","")+"neveractual9876";
const hex=bytes=>Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,"0")).join("");
export const useDirectPaymentMock=env=>env.EMORVA_DIRECT_TEST_TRANSPORT_KIND===TRANSPORT_SCOPE;
export async function createBoundDirectPaymentMock(env,merchantId){
 if(!useDirectPaymentMock(env)||env.EMORVA_DIRECT_ENV!=="isolated"||merchantId!==env.EMORVA_DIRECT_TEST_MERCHANT)throw new Error("Fixture disabled.");
 const prefix="https://emorva-test-transport.invalid";
 return createPaystackServiceTransport({
  config:{enabled:true,merchantId,mode:"test",boundCredentialKind:"restricted",
   boundCredentialFingerprint:hex(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value)))},
  credential:{kind:"restricted",mode:"test",merchantId,value},
  history:createPaystackAttemptHistory(env.DB),
  http:async req=>{
   const u=new URL(req.url);
   if(u.origin!=="https://api.paystack.co"||u.search||u.hash)throw new Error("Nonfixture target refused.");
   const path=req.method==="POST"&&u.pathname==="/transaction/initialize"?"/initialize":
     req.method==="GET"&&/^\/transaction\/verify\/EMORVA-TEST-[A-Za-z0-9]{16,55}$/.test(u.pathname)?u.pathname.replace("/transaction",""):null;
   if(!path)throw new Error("Nonfixture operation refused.");
   const headers={"x-emorva-test-merchant":merchantId,"content-type":"application/json"};
   const body=req.method==="POST"?await req.text():undefined;
   // Deliberately do not copy the Authorization header into the fixture.
   const response=await env.DIRECT_TEST_TRANSPORT.fetch(new Request(prefix+path,{method:req.method,headers,body,signal:req.signal}));
   if(!response.ok)return response;
   const fixture=await response.json();
   if(req.method==="POST"){
    if(fixture?.domain!=="test")return Response.json({status:false},{status:502});
    return Response.json({status:true,data:{reference:fixture.reference,authorization_url:"https://checkout.paystack.com/synthetic_no_redirect"}});
   }
   return Response.json({status:true,data:fixture});
  }
 });
}
