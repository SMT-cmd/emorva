import {ApiError,boundedBody} from "./auth.js";
const api="https://api.paystack.co";
const enc=new TextEncoder();
const canonicalOrigin="https://emorva.afrinethub.com.ng";
const referenceOK=x=>typeof x==="string"&&/^[A-Za-z0-9.-]{10,100}$/.test(x);
const amountOK=x=>Number.isSafeInteger(x)&&x>0;
const emailOK=x=>typeof x==="string"&&x.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x);
const invalid=()=>new ApiError(409,"Payment could not be independently confirmed.");
const configured=env=>env.EMORVA_PAYSTACK_MERCHANT_ID==="2159180"&&typeof env.EMORVA_PAYSTACK_SECRET_KEY==="string"&&/^(?:sk|rk)_live_[A-Za-z0-9_-]{20,120}$/.test(env.EMORVA_PAYSTACK_SECRET_KEY);
export const paystackAvailable=env=>configured(env)&&env.EMORVA_PAYSTACK_ENABLED==="approved";
export const paystackCredentials=configured;
// Paystack transaction IDs are uint64. Never coerce an already-imprecise Number.
export function paystackTransactionId(value){
 const str=typeof value==="number"&&Number.isSafeInteger(value)?String(value):value;
 if(typeof str!=="string"||!(/^[1-9][0-9]{0,19}$/).test(str)||BigInt(str)>18446744073709551615n)throw invalid();
 return str;
}
const codeOK=code=>typeof code==="string"&&/^ACCT_[A-Za-z0-9]{6,50}$/.test(code);
function shares(split){
 if(!split||split.type!=="flat"||split.bearer_type!=="account"||!Array.isArray(split.subaccounts)||split.subaccounts.length<1||split.subaccounts.length>2)throw invalid();
 const values=split.subaccounts.map(({subaccount,share})=>{
  const code=typeof subaccount==="string"?subaccount:subaccount?.subaccount_code;
  if(!codeOK(code)||!amountOK(share))throw invalid();
  return {subaccount:code,share};
 });
 values.sort((a,b)=>a.subaccount.localeCompare(b.subaccount));
 if(new Set(values.map(x=>x.subaccount)).size!==values.length)throw invalid();
 return values;
}
const sameShares=(expected,got)=>JSON.stringify(shares(expected))===JSON.stringify(shares(got));
function cleanSplit(split,amount){
 const subaccounts=shares(split);
 if(subaccounts.reduce((n,s)=>n+s.share,0)>=amount)throw invalid();
 return {type:"flat",bearer_type:"account",subaccounts};
}
async function call(env,path,params,fetcher){
 if(!configured(env))throw new ApiError(503,"Payment verification unavailable.");
 let response;
 try {response=await fetcher(api+path,{method:params?"POST":"GET",redirect:"manual",signal:AbortSignal.timeout(8000),
  headers:{"authorization":"Bearer "+env.EMORVA_PAYSTACK_SECRET_KEY,"content-type":"application/json"},
  ...(params?{body:JSON.stringify(params)}:{})});}
 catch {throw new ApiError(503,"Checkout service unavailable. Check your existing order before retrying.");}
 if(response.redirected||(response.status>=300&&response.status<400)||!response.ok)throw new ApiError(503,"Checkout service unavailable. Check your existing order before retrying.");
 let result;
 try{result=await response.json();}catch{throw invalid();}
 if(result?.status!==true||!result.data||typeof result.data!=="object")throw invalid();
 return result.data;
}
export async function initializePaystack(env,{reference,amount,email,callbackUrl,metadata,split},fetcher=fetch){
 if(!paystackAvailable(env)||!referenceOK(reference)||!amountOK(amount)||!emailOK(email))throw new ApiError(503,"Checkout unavailable.");
 let dest;
 try{dest=new URL(callbackUrl);}catch{throw invalid();}
 if(dest.origin!==canonicalOrigin||dest.username||dest.password||dest.search||dest.hash||!["/intro-payment-return","/crown"].includes(dest.pathname))throw invalid();
 const data=await call(env,"/transaction/initialize",{reference,amount,currency:"NGN",email:email.trim().toLowerCase(),callback_url:dest.href,
  ...(metadata?{metadata:JSON.stringify(metadata)}:{}),...(split?{split:cleanSplit(split,amount)}:{})},fetcher);
 let url;
 try{url=new URL(data.authorization_url);}catch{throw invalid();}
 if(data.reference!==reference||url.origin!=="https://checkout.paystack.com"||url.username||url.password||url.search||url.hash||!/^\/[A-Za-z0-9_-]{8,120}$/.test(url.pathname))throw invalid();
 return {checkoutUrl:url.href,reference};
}
export async function verifyPaystack(env,reference,fetcher=fetch){
 if(!referenceOK(reference))throw invalid();
 return call(env,"/transaction/verify/"+encodeURIComponent(reference),null,fetcher);
}
export function assertPaystackCapture(data,expected){
 const {reference,amount,createdMs,now=Date.now(),split}=expected;
 if(!data||data.status!=="success"||data.domain!=="live"||data.currency!=="NGN"||
   data.reference!==reference||data.amount!==amount||!amountOK(amount))throw invalid();
 if(data.integration!=null&&String(typeof data.integration==="object"?data.integration.id:data.integration)!=="2159180")throw invalid();
 const transactionId=paystackTransactionId(data.id);
 const paidMs=typeof data.paid_at==="string"?Date.parse(data.paid_at):NaN;
 if(!Number.isSafeInteger(paidMs)||paidMs<=0||paidMs>now+60000||
   (Number.isSafeInteger(createdMs)&&paidMs<createdMs))throw invalid();
 // Confirm exact flat provider allocation when present; never infer settlement.
 if(split){
  if(!sameShares(cleanSplit(split,amount),data.split))throw invalid();
 }else if(split===null){
  if(data.split&&Object.keys(data.split).length||data.subaccount&&Object.keys(data.subaccount).length||data.split_code)throw invalid();
 }
 const feesMinor=data.fees;
 if(!Number.isSafeInteger(feesMinor)||feesMinor<0||feesMinor>=amount)throw invalid();
 return {transactionId,paidMs,verifiedMs:now,feesMinor};
}
function hexBytes(value){return Uint8Array.from(value.match(/../g),x=>parseInt(x,16));}
async function macOK(secret,body,signature){
 if(!/^[a-f0-9]{128}$/.test(signature||""))return false;
 const key=await crypto.subtle.importKey("raw",enc.encode(secret),{name:"HMAC",hash:"SHA-512"},false,["verify"]);
 return crypto.subtle.verify("HMAC",key,hexBytes(signature),body);
}
export async function verifiedPaystackEvent(env,request,now=Date.now()){
 if(!configured(env)||request.method!=="POST")throw new ApiError(404,"Not found.");
 const raw=await boundedBody(request,65536);
 let authenticated=false;
 // New Paystack webhook signing secret takes precedence; no downgrade if configured.
 if(env.EMORVA_PAYSTACK_WEBHOOK_SECRET){
  const secret=env.EMORVA_PAYSTACK_WEBHOOK_SECRET;
  const header=request.headers.get("paystack-signature")||"";
  if(!/^whsec_[A-Za-z0-9_-]{20,200}$/.test(secret)||header.length>2048)throw new ApiError(401,"Unverified payment event.");
  const fields=header.split(","),times=fields.filter(f=>f.startsWith("t="));
  if(times.length!==1||!/^t=\d{10}$/.test(times[0]))throw new ApiError(401,"Unverified payment event.");
  const timestamp=times[0].slice(2);
  if(Math.abs(now/1000-Number(timestamp))>300)throw new ApiError(401,"Unverified payment event.");
  const prefix=enc.encode(timestamp+"."),signed=new Uint8Array(prefix.length+raw.length);
  signed.set(prefix);signed.set(raw,prefix.length);
  for(const field of fields.filter(f=>/^v1=whk_[A-Za-z0-9_-]+:[a-f0-9]{128}$/.test(f))){
   if(await macOK(secret,signed,field.split(":")[1])){authenticated=true;break;}
  }
 }else if(env.EMORVA_PAYSTACK_SECRET_KEY.startsWith("sk_live_")) authenticated=await macOK(env.EMORVA_PAYSTACK_SECRET_KEY,raw,request.headers.get("x-paystack-signature"));
 if(!authenticated)throw new ApiError(401,"Unverified payment event.");
 let event;
 try{event=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(raw));}catch{throw invalid();}
 if(!event||typeof event.event!=="string"||!event.data||typeof event.data!=="object")throw invalid();
 return event;
}
// Event formats differ: successful payment has direct reference; refund/dispute
// may deliver an embedded transaction or only its numeric provider ID.
export function paystackEventIdentity(event){
 if(event.event==="charge.success"){
  return {reference:referenceOK(event.data.reference)?event.data.reference:null,transactionId:paystackTransactionId(event.data.id)};
 }
 if(/^refund\.|^charge\.dispute\./.test(event.event)){
  const transaction=event.data.transaction;
  const ref=transaction?.reference??event.data.transaction_reference;
  const id=transaction&&typeof transaction==="object"?transaction.id:transaction??event.data.transaction_id;
  const reference=referenceOK(ref)?ref:null;
  let transactionId=null;try{transactionId=paystackTransactionId(id);}catch{if(!reference)throw invalid();}
  return {reference,transactionId};
 }
 return null;
}
// A mapping is independently confirmed by the provider using Emorva's key.
// Account names/numbers are not returned, persisted or logged here.
export async function verifyPaystackSubaccount(env,code,fetcher=fetch,beneficiary=null){
 if(!codeOK(code))throw invalid();
 const v=await call(env,"/subaccount/"+encodeURIComponent(code),null,fetcher);
 const normalize=x=>typeof x==="string"?x.normalize("NFKC").trim().replace(/\s+/g," ").toLowerCase():null;
 const exact=!beneficiary||(normalize(v.account_name)===normalize(beneficiary.beneficiary_name)&&normalize(v.settlement_bank)===normalize(beneficiary.bank_name)&&typeof v.account_number==="string"&&/^\d{10}$/.test(v.account_number)&&v.account_number.slice(-4)===beneficiary.last_four);
 return exact&&v.subaccount_code===code&&v.domain==="live"&&String(v.integration)==="2159180"&&
  (v.managed_by_integration==null||String(v.managed_by_integration)==="2159180")&&
  v.active===true&&v.is_verified===true&&v.currency==="NGN";
}

// Agent provisioning calls never store or log a full bank account number.
const bankCodeOK=x=>typeof x==="string"&&/^\d{2,12}$/.test(x);
const bankNumberOK=x=>typeof x==="string"&&/^\d{10}$/.test(x);
export async function listPaystackBanks(env,fetcher=fetch){
 if(!paystackAvailable(env))throw invalid();
 const banks=await call(env,"/bank?country=nigeria&currency=NGN",null,fetcher);
 if(!Array.isArray(banks)||banks.length>1000)throw invalid();
 return banks.filter(b=>bankCodeOK(b.code)&&typeof b.name==="string"&&b.name.length<=120&&b.name.trim()&&b.active!==false)
  .map(b=>({code:b.code,name:b.name.trim()}));
}
export async function resolvePaystackAgentAccount(env,bank,number,fetcher=fetch){
 if(!paystackAvailable(env)||!bankCodeOK(bank)||!bankNumberOK(number))throw new ApiError(400,"Choose a bank and enter ten account digits.");
 const banks=await listPaystackBanks(env,fetcher),matches=banks.filter(b=>b.code===bank);
 if(matches.length!==1)throw invalid();
 const v=await call(env,"/bank/resolve?account_number="+encodeURIComponent(number)+"&bank_code="+encodeURIComponent(bank),null,fetcher);
 if(v.account_number!==number||typeof v.account_name!=="string"||v.account_name.trim().length<3||v.account_name.length>120)throw invalid();
 return {bankCode:bank,bankName:matches[0].name,accountName:v.account_name.trim(),lastFour:number.slice(-4)};
}
export async function createPaystackAgentCandidate(env,bank,number,name,fetcher=fetch){
 if(!paystackAvailable(env)||!bankCodeOK(bank)||!bankNumberOK(number)||typeof name!=="string"||name.length<3||name.length>120)throw invalid();
 // Default percentage retains the entire amount in the main account. Only
 // the existing independently-approved flat split can allocate to partners.
 const v=await call(env,"/subaccount",{business_name:name,settlement_bank:bank,account_number:number,percentage_charge:100},fetcher);
 if(!codeOK(v.subaccount_code))throw invalid();
 return {subaccount:v.subaccount_code};
}
