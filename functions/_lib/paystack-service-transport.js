// Server-only. Use only existing signed-off Emorva merchant secret bindings.
// https://paystack.com/docs/api/transaction/
// No global fetch is captured: deployment must explicitly inject server fetch
// and a durable attempt store; all tests inject a fake transport.
import {authenticatePaystackSignedEvent} from "./direct-payment-draft.js";
import {quotePaystackLocalFee} from "./paystack-ngn-fee.js";

const refPattern=/^[a-zA-Z0-9.=\-]{12,88}$/;
const validId=v=>typeof v==="string"&&/^[a-zA-Z0-9_.:-]{1,100}$/.test(v);
const nonzero=v=>Number.isSafeInteger(v)&&v>0;
const allowedChannel=["bank_transfer"];
const check=(condition,code)=>{if(!condition)throw new Error(code)};
async function sha(value){
 const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));
 return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");
}
function sameHex(x,y) {
 if(typeof x!=="string"||typeof y!=="string"||x.length!==y.length)return false;
 let d=0; for(let i=0;i<x.length;i++)d|=x.charCodeAt(i)^y.charCodeAt(i);return d===0;
}
async function boundedJson(response){
 const max=128*1024;
 const r=response.body?.getReader();
 check(r,"paystack_response_invalid");
 const dec=new TextDecoder("utf-8",{fatal:true});
 let count=0,text="";
 try{
  while(true){
   const {done,value}=await r.read();if(done)break;
   count+=value.length;
   check(count<=max,"paystack_response_invalid");
   text+=dec.decode(value,{stream:true});
  }
  return JSON.parse(text+dec.decode());
 }finally{try{await r.cancel()}catch{/* no provider payloads in errors */}}
}
function checkoutUrl(value) {
 if(typeof value!=="string")return null;
 try {
  const u=new URL(value);
  return u.origin==="https://checkout.paystack.com"&&!u.username&&!u.password&&!u.search&&!u.hash&&
    /^\/[A-Za-z0-9_-]{8,100}$/.test(u.pathname)?u.href:null;
 } catch{return null}
}
export async function createPaystackServiceTransport({config,credential,history,http}){
 check(config?.enabled===true && validId(config.merchantId) && ["test","live"].includes(config.mode) &&
  typeof http==="function" && typeof history?.claim==="function" &&
  typeof history?.recordStarted==="function","paystack_transport_disabled");
 const mode=config.mode,merchantId=config.merchantId;
 const kind=credential?.kind;
 check((kind==="restricted"||kind==="secret")&&credential.mode===mode&&credential.merchantId===merchantId&&
   typeof credential.value==="string" &&
   new RegExp("^"+(kind==="restricted"?"rk":"sk")+"_"+mode+"_[a-zA-Z0-9]{20,160}$").test(credential.value),
   "paystack_credential_binding_mismatch");
 check(config.boundCredentialKind===kind&&/^[0-9a-f]{64}$/.test(config.boundCredentialFingerprint||"")&&
   sameHex(await sha(credential.value),config.boundCredentialFingerprint),"paystack_credential_binding_mismatch");
 check(mode!=="live" || (config.liveApproved===true && config.sandboxEvidence==="verified"),"paystack_transport_disabled");
 const timeout=config.timeoutMs??4500;
 check(Number.isInteger(timeout)&&timeout>=100&&timeout<=12000,"paystack_timeout_invalid");
 const key=credential.value;
 const legacyAllowed=config.legacyWebhookExplicit===true&&kind==="secret";
 async function api(path,method,payload){
  const ctl=new AbortController();
  let timer;
  const req=(async()=>{
   const reply=await http(new Request("https://api.paystack.co"+path,{
    method,redirect:"error",headers:{"authorization":"Bearer "+key,"accept":"application/json",
       ...(payload?{"content-type":"application/json"}:{})},body:payload?JSON.stringify(payload):undefined,signal:ctl.signal
   }));
   if(reply.status===404&&method==="GET")return {status:"not_found"};
   if(!reply.ok)throw new Error("paystack_provider_unavailable");
   const json=await boundedJson(reply);
   check(json?.status===true&&json.data&&typeof json.data==="object","paystack_response_invalid");
   return {status:"ok",data:json.data};
  })();
  try{
   return await Promise.race([req,new Promise((_,reject)=>{timer=setTimeout(()=>{
      ctl.abort();reject(new Error("paystack_timeout"));
   },timeout)})]);
  }catch(e){
   if(e?.message==="paystack_timeout")throw e;
   throw new Error("paystack_provider_unavailable");
  }finally{clearTimeout(timer)}
 }
 function scope(attempt) {
  check(attempt?.merchantId===merchantId&&attempt.mode===mode&&refPattern.test(attempt.reference||""),
    "paystack_merchant_mode_mismatch");
 }
 async function verify(attempt){
  scope(attempt);
  const reply=await api("/transaction/verify/"+encodeURIComponent(attempt.reference),"GET");
  if(reply.status==="not_found")return reply;
  const v=reply.data;
  check(v.reference===attempt.reference && v.domain===mode && v.currency==="NGN" &&
    nonzero(v.id) && nonzero(v.amount) && typeof v.status==="string","paystack_verification_mismatch");
  // This is a capture lookup, not evidence of settlement. Only return fields
  // consumed by the currently isolated proof/reconciliation callers.
  return {status:"observed",data:{domain:v.domain,reference:v.reference,currency:v.currency,id:v.id,
    amount:v.amount,status:v.status,channel:v.channel,fees:v.fees,requested_amount:v.requested_amount,
    paid_at:v.paid_at??v.paidAt}};
 }
 // Verify ONLY an approved, previously existing synthetic wallet capture. No
 // initialize, customer/account mutations, history writes or settlement signal.
 async function observeWalletTestCapture(attempt){
  scope(attempt);
  check(mode==="test"&&attempt.purpose==="wallet_capture_fixture"&&
    /^wf-test-[a-zA-Z0-9-]{16,48}$/.test(attempt.reference)&&
    /^CUS_[a-zA-Z0-9]{6,50}$/.test(attempt.customerCode??"")&&
    /^[a-zA-Z0-9._+-]+@example\.test$/.test(attempt.email??"")&&attempt.email.length<=254,
    "paystack_wallet_fixture_only");
  const fee=quotePaystackLocalFee(500000,{currency:"NGN",channel:"bank_transfer",policy:"paystack_ngn_local_v1",
    collectionMode:attempt.collectionMode,dashboardPassFees:attempt.dashboardPassFees});
  const reply=await api("/transaction/verify/"+encodeURIComponent(attempt.reference),"GET");
  if(reply.status==="not_found")return {status:"not_found",mode,settlementProven:false,ledgerChanged:false};
  const v=reply.data, empty=x=>x===null||(x!==null&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===0);
  check(v.reference===attempt.reference&&v.domain==="test"&&v.currency==="NGN"&&nonzero(v.id)&&
    v.customer?.customer_code===attempt.customerCode&&v.customer?.email===attempt.email,
    "paystack_verification_mismatch");
  if(v.status!=="success")return {status:"capture_unconfirmed",mode,settlementProven:false,ledgerChanged:false};
  check(v.channel===fee.channel&&v.requested_amount===fee.initializeKobo&&v.amount===fee.totalKobo&&
    v.fees===fee.processingFeeKobo&&Object.hasOwn(v,"split")&&empty(v.split)&&
    Object.hasOwn(v,"subaccount")&&empty(v.subaccount)&&(v.split_code==null||v.split_code===""),
    "paystack_wallet_capture_mismatch");
  return {status:"wallet_test_capture_observed",mode,reference:attempt.reference,providerId:v.id,
    currency:"NGN",channel:v.channel,principalKobo:fee.baseKobo,processingFeeKobo:v.fees,
    grossKobo:v.amount,requestedKobo:v.requested_amount,noSplitObserved:true,
    settlementProven:false,ledgerChanged:false};
 }
 async function readOnly(attempt){
  try{return {status:"verification_only",observation:await verify(attempt)}}catch{return {status:"review"}}
 }
 async function initialize(attempt){
  scope(attempt);
  check(validId(attempt.operationId)&&attempt.pricing && attempt.pricing.currency==="NGN" &&
     allowedChannel.includes(attempt.pricing.channel) && nonzero(attempt.pricing.initializeKobo) &&
     ["provider_auto","app_markup"].includes(attempt.pricing.collectionMode) &&
     attempt.pricing.initializeKobo===(attempt.pricing.collectionMode==="provider_auto"?attempt.pricing.baseKobo:attempt.pricing.totalKobo) &&
     attempt.email?.length<=254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(attempt.email),"paystack_payment_invalid");
  check(Array.isArray(attempt?.recipients)&&attempt.recipients.length>=1&&attempt.recipients.length<=2,
    "paystack_split_invalid");
  const subaccounts=attempt.recipients.map(r=>{
    check(/^ACCT_[a-zA-Z0-9]{6,40}$/.test(r?.subaccount||"")&&nonzero(r.share),"paystack_split_invalid");
    return {subaccount:r.subaccount,share:r.share};
  });
  check(new Set(subaccounts.map(r=>r.subaccount)).size===subaccounts.length&&
    nonzero(attempt.platformFeeKobo)&&
    subaccounts.reduce((a,b)=>a+b.share,0)===attempt.pricing.baseKobo-attempt.platformFeeKobo,"paystack_split_invalid");
  const body={reference:attempt.reference,email:attempt.email,currency:"NGN",
    amount:attempt.pricing.initializeKobo,channels:[attempt.pricing.channel],
    split:{type:"flat",bearer_type:"account",subaccounts}};
  return dispatch(attempt,body);
 }
 async function initializeTestCompanyStock(attempt){
  scope(attempt);
  check(mode==="test"&&attempt.purpose==="agent_stock_fixture"&&attempt.pricing?.baseKobo===1000000&&
    attempt.pricing?.currency==="NGN"&&attempt.pricing.channel==="bank_transfer"&&validId(attempt.operationId)&&
    nonzero(attempt.pricing.initializeKobo)&&["provider_auto","app_markup"].includes(attempt.pricing.collectionMode)&&
    attempt.pricing.initializeKobo===(attempt.pricing.collectionMode==="provider_auto"?attempt.pricing.baseKobo:attempt.pricing.totalKobo)&&
    typeof attempt.email==="string"&&attempt.email.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(attempt.email)&&
    !attempt.recipients&&!attempt.platformFeeKobo,"paystack_stock_fixture_only");
  // A company stock purchase is not a direct introduction: no split or subaccount is ever populated.
  return dispatch(attempt,{reference:attempt.reference,email:attempt.email,currency:"NGN",
   amount:attempt.pricing.initializeKobo,channels:[attempt.pricing.channel]});
 }
 async function dispatch(attempt,body){
  // At most one remote initialize for this immutable attempt. Network ambiguity
  // remains lookup-only (even Paystack 404 can be a race). A durable UNIQUE
  // reference across merchant/mode and logical quote must back history.claim.
  const id=Object.freeze({merchantId,mode,operationId:attempt.operationId,reference:attempt.reference,
   fingerprint:await sha(JSON.stringify(body))});
  const prior=await history.claim(id);
  check(prior?.fingerprint===id.fingerprint&&prior?.reference===id.reference,"paystack_attempt_mismatch");
  if(prior.state==="started"){
   const url=checkoutUrl(prior.url);
   return url?{status:"ready",url,replayed:true}:readOnly(attempt);
  }
  if(prior.state!=="claimed")return readOnly(attempt);
  try{
   const result=await api("/transaction/initialize","POST",body);
   const url=checkoutUrl(result?.data?.authorization_url);
   if(result?.data?.reference!==attempt.reference||!url)return readOnly(attempt);
   await history.recordStarted(id,url);
   return {status:"ready",url,replayed:false};
  }catch{return readOnly(attempt)}
 }
 async function authenticate({raw,modernHeader,legacyHeader,signingKeys,nowSeconds}){
  if(modernHeader!=null)return authenticatePaystackSignedEvent(raw,modernHeader,signingKeys,nowSeconds,mode,merchantId);
  if(!legacyAllowed||!(raw instanceof Uint8Array)||raw.length>128*1024||
     !/^[0-9a-f]{128}$/.test(legacyHeader||""))return null;
  const hmac=await crypto.subtle.importKey("raw",new TextEncoder().encode(key),{name:"HMAC",hash:"SHA-512"},false,["verify"]);
  const sig=Uint8Array.from(legacyHeader.match(/../g),v=>parseInt(v,16));
  if(!await crypto.subtle.verify("HMAC",hmac,sig,raw))return null;
  try{const event=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(raw));return event?.data?.domain===mode?event:null}catch{return null}
 }
 return Object.freeze({initialize,initializeTestCompanyStock,verify,observeWalletTestCapture,authenticate});
}
