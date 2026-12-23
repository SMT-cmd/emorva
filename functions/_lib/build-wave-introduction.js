import {approvedCashPrice} from "./intro-cash-pricing.js";
import {ApiError} from "./auth.js";
import {introExchangeEnabled,validIntroId} from "./intro-exchange.js";
import {introductionContactsEnabled} from "./introduction-contacts.js";

const origin="https://buildwave.slttradehub.trade";
export const callbackPath="/api/intro-build-wave-events";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const attemptPattern=/^BW-[A-Za-z0-9-]{6,80}$/;
const safeIntents=new Set(["friends","activity","jog","gym","study","gaming","casual","serious","private","marriage","travel","event","creator"]);
const rulePattern=/^[A-Za-z0-9_-]{3,128}$/;
const emailPattern=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const table="staged_intro_build_wave_orders";
const enc=new TextEncoder();
const notAvailable=()=>new ApiError(409,"This introduction cannot use Build Wave.");

function registration(env){
 const {EMORVA_BW_PROJECT:project,EMORVA_BW_API:api,EMORVA_BW_CALLBACK:callback,EMORVA_BW_SELLER:merchant,
  EMORVA_BW_PROVIDER:provider,EMORVA_BW_ACCOUNT:account}=env;
 if(!/^[a-z][a-z0-9_]{1,31}$/.test(project||"")||typeof api!=="string"||typeof callback!=="string"||
  api===callback||api.length<32||callback.length<32||!merchant||!account||provider!=="kora")
  throw new ApiError(503,"Build Wave is not configured.");
 return {project,api,callback,merchant,provider,account};
}
async function key(secret){return crypto.subtle.importKey("raw",enc.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign","verify"]);}
async function sign(secret,value){
 return Array.from(new Uint8Array(await crypto.subtle.sign("HMAC",await key(secret),enc.encode(value))),
  v=>v.toString(16).padStart(2,"0")).join("");
}
async function verify(secret,value,sig){
 return /^[a-f0-9]{64}$/.test(sig||"")&&crypto.subtle.verify("HMAC",await key(secret),
  Uint8Array.from(sig.match(/../g),v=>Number.parseInt(v,16)),enc.encode(value));
}
const canonical=(project,time,path,body)=>[project,time,"POST",path,body].join("\n");
async function signedPost(c,path,data){
 const raw=JSON.stringify({...data,project:c.project}),time=String(Date.now());
 const response=await fetch(origin+path,{method:"POST",body:raw,redirect:"error",signal:AbortSignal.timeout(8000),headers:{
  "content-type":"application/json","x-project":c.project,"x-time":time,"x-signature":await sign(c.api,canonical(c.project,time,path,raw))
 }});
 if(!response.ok)throw new ApiError(503,"Build Wave has not confirmed this checkout. Don't pay another way until you check its status.");
 return response.json();
}
async function offer(env,eligibility){
 const intent=eligibility?.intent_id;
 if(!safeIntents.has(intent))return null;
 const terms=await approvedCashPrice(env,eligibility);
 if(!terms)return null;
 let routes;
 try{routes=JSON.parse(env.EMORVA_BW_INTRO_SPLIT_ROUTES||"[]");}catch{return null;}
 if(!Array.isArray(routes)||routes.length>10000)return null;
 const matches=routes.filter(r=>r&&r.requesterAgent===eligibility.requester_agent&&
  r.recipientAgent===eligibility.recipient_agent&&r.intent===intent&&r.pricingVersion===terms.pricingVersion);
 if(matches.length!==1)return null;
 const r=matches[0];
 if(typeof r.splitRoute!=="string"||typeof r.splitReference!=="string"||!rulePattern.test(r.splitRoute)||!rulePattern.test(r.splitReference)||
  r.amountMinor!==terms.amount||r.splitKind!==terms.splitKind||r.requesterAgentAmountMinor!==terms.requesterAgentAmountMinor||
  r.recipientAgentAmountMinor!==terms.recipientAgentAmountMinor||r.platformAmountMinor!==terms.platformAmountMinor)return null;
 return {sku:"intro_"+intent,...terms,requesterAgent:r.requesterAgent,recipientAgent:r.recipientAgent,splitRoute:r.splitRoute,splitReference:r.splitReference};
}
const canOpen=env=>env.EMORVA_BW_INTRO_CHECKOUT==="enabled"&&env.EMORVA_BW_INTRO_SPLIT==="enabled"&&introExchangeEnabled(env)&&introductionContactsEnabled(env);
const canRead=env=>canOpen(env)||env.EMORVA_BW_INTRO_READS==="enabled";
const canDrain=env=>canOpen(env)||env.EMORVA_BW_INTRO_DRAIN==="enabled";
const noStore={"cache-control":"private, no-store","referrer-policy":"no-referrer","x-content-type-options":"nosniff"};

export function createBuildWaveIntroduction(env){
 const q=(sql,...args)=>env.DB.prepare(sql).bind(...args);
 const row=(id,member)=>q("SELECT o.* FROM "+table+" o JOIN members m ON m.id=o.payer_id WHERE o.connection_id=? AND o.payer_id=? AND m.status='active' AND m.adult_assurance_status='passed'",id,member).first();
 const eligible=(id,member)=>q("SELECT intent_id,requester_agent,recipient_agent FROM staged_intro_build_wave_split_eligible WHERE id=? AND requester_id=?",id,member).first();
 const labels=o=>o?.state==="success"&&!o.released_at?"review":o?.state||null;
 const sameRegistration=(o,c)=>o.merchant===c.merchant&&o.provider===c.provider&&o.account===c.account;
 const sameSplit=(o,p)=>o.requester_agent===p.requesterAgent&&o.recipient_agent===p.recipientAgent&&
  o.split_route===p.splitRoute&&o.split_reference===p.splitReference&&o.pricing_version===p.pricingVersion&&o.split_kind===p.splitKind&&o.platform_amount_minor===p.platformAmountMinor&&
  o.requester_agent_amount_minor===p.requesterAgentAmountMinor&&o.recipient_agent_amount_minor===p.recipientAgentAmountMinor;
 const splitFields=p=>({splitRoute:p.splitRoute,splitReference:p.splitReference,pricingVersion:p.pricingVersion,splitKind:p.splitKind,platformAmountMinor:p.platformAmountMinor,requesterAgentAmountMinor:p.requesterAgentAmountMinor,recipientAgentAmountMinor:p.recipientAgentAmountMinor});
 const storedSplit=o=>({splitRoute:o.split_route,splitReference:o.split_reference,pricingVersion:o.pricing_version,splitKind:o.split_kind,platformAmountMinor:o.platform_amount_minor,requesterAgentAmountMinor:o.requester_agent_amount_minor,recipientAgentAmountMinor:o.recipient_agent_amount_minor});
 const matchesSplit=(expected,v)=>!!v&&Object.entries(expected).every(([k,x])=>v[k]===x);
 const statusValue=o=>({state:labels(o),reserved:!!o,reference:o?.reference||null});
 async function capability(c,p){
  const result=await signedPost(c,"/v1/capability",{sku:p.sku,amountMinor:p.amount,currency:"NGN",environment:"live",merchant:c.merchant,provider:c.provider,account:c.account,...splitFields(p)});
  return result?.eligible===true&&matchesSplit(splitFields(p),result);
 }
 async function apply(c,v){
  if(!v||!uuid.test(v.orderId||"")||!/^emorva-intro-[0-9a-f-]{36}$/.test(v.reference||"")||
   v.project!==c.project||v.currency!=="NGN"||v.environment!=="live"||v.merchant!==c.merchant||v.provider!==c.provider||v.account!==c.account||
   !Number.isSafeInteger(v.version)||v.version<1||v.eventId!=="bw-"+v.version||
   !["pending","failed","cancelled","success","refunded"].includes(v.status)||!attemptPattern.test(v.attempt||"")||v.verified!==(v.status!=="pending"))
   throw new ApiError(409,"Build Wave outcome did not match.");
  const o=await q("SELECT * FROM "+table+" WHERE reference=?",v.reference).first();
  if(!o||!sameRegistration(o,c)||o.order_id!==v.orderId||o.amount_minor!==v.amountMinor||o.sku!==v.sku||v.agentPayoutStatus!=="unverified"||!matchesSplit(storedSplit(o),v))
   throw new ApiError(409,"Build Wave order did not match.");
  // A verified late payment with invalidated consent is recorded for manual
  // refund review, never granted a contact release. No refund is fabricated.
  await q("UPDATE "+table+" AS o SET state=?,version=?,attempt_ref=?,last_event_at=datetime('now'),released_at=CASE WHEN ?='success' AND "+
   "o.invalidated=0 AND EXISTS(SELECT 1 FROM staged_intro_build_wave_eligible a WHERE a.id=o.connection_id AND a.requester_id=o.payer_id) "+
   "THEN datetime('now') ELSE o.released_at END WHERE o.reference=? AND o.order_id=? AND o.version<? AND o.state<>'refunded' AND (o.state<>'success' OR ?='refunded')",
   v.status,v.version,v.attempt,v.status,v.reference,v.orderId,v.version,v.status).run();
 }
 return {
  async quote(member,id){
   if(!validIntroId(id))throw notAvailable();
   if(!canRead(env))return {amountMinor:null,...statusValue(null)};
   const o=await row(id,member),available=canOpen(env)?await eligible(id,member):null;
   const p=await offer(env,available);
   const state=statusValue(o), payable=o?!o.invalidated&&["created","failed","cancelled"].includes(o.state):true;
   if(!p||!payable||o&&(o.sku!==p.sku||o.amount_minor!==p.amount||!sameSplit(o,p)))return {amountMinor:null,...state};
   try{
    const c=registration(env);
    return {amountMinor:(!o||sameRegistration(o,c))&&await capability(c,p)?p.amount:null,...state};
   }catch{return {amountMinor:null,...state};}
  },
  async checkout(member,{id,confirmed,amountMinor,email}){
   if(!canOpen(env)||!validIntroId(id)||confirmed!==true)throw notAvailable();
   if(typeof email!=="string"||email.length>254||!emailPattern.test(email))throw new ApiError(400,"Enter the email address for your payment receipt.");
   const c=registration(env),allowed=await eligible(id,member),p=await offer(env,allowed);
   if(!p||p.amount!==amountMinor)throw notAvailable();
   const existing=await row(id,member);
   if(existing&&(existing.invalidated||!sameRegistration(existing,c)||existing.sku!==p.sku||existing.amount_minor!==p.amount||
    !sameSplit(existing,p)||!["created","failed","cancelled"].includes(existing.state)))throw notAvailable();
   if(!await capability(c,p))throw notAvailable();
   const person=await q("SELECT public_name FROM member_profiles WHERE member_id=?",member).first();
   const name=person?.public_name?.trim();
   if(typeof name!=="string"||name.length<2||name.length>120)throw new ApiError(409,"Finish your Emorva profile before checkout.");
   await q("INSERT INTO "+table+" (connection_id,payer_id,reference,sku,amount_minor,merchant,provider,account,requester_agent,recipient_agent,split_route,split_reference,requester_agent_amount_minor,recipient_agent_amount_minor,pricing_version,split_kind,platform_amount_minor) "+
    "SELECT a.id,a.requester_id,?,?,?,?,?,?,a.requester_agent,a.recipient_agent,?,?,?,?,?,?,? FROM staged_intro_build_wave_split_eligible a WHERE a.id=? AND a.requester_id=? AND a.intent_id=? AND a.requester_agent=? AND a.recipient_agent=? "+
    "ON CONFLICT(connection_id) DO NOTHING","emorva-intro-"+crypto.randomUUID(),p.sku,p.amount,c.merchant,c.provider,c.account,p.splitRoute,p.splitReference,p.requesterAgentAmountMinor,p.recipientAgentAmountMinor,p.pricingVersion,p.splitKind,p.platformAmountMinor,id,member,allowed.intent_id,p.requesterAgent,p.recipientAgent).run();
   const o=await row(id,member);
   if(!o||o.invalidated||!sameRegistration(o,c)||o.sku!==p.sku||o.amount_minor!==p.amount||!sameSplit(o,p)||
    !["created","failed","cancelled"].includes(o.state)||!sameSplit(o,(await offer(env,await eligible(id,member)))||{}))throw notAvailable();
   const result=await signedPost(c,"/v1/orders",{reference:o.reference,sku:o.sku,amountMinor:o.amount_minor,name,email,currency:"NGN",environment:"live",...storedSplit(o)});
   if(!matchesSplit(storedSplit(o),result)||!uuid.test(result?.orderId||"")||!/^https:\/\/buildwave\.slttradehub\.trade\/open\/[a-f0-9-]{72}$/.test(result?.checkoutUrl||""))
    throw new ApiError(503,"Build Wave returned an unrecognized checkout.");
   const bound=await q("UPDATE "+table+" SET order_id=? WHERE reference=? AND (order_id IS NULL OR order_id=?)",
    result.orderId,o.reference,result.orderId).run();
   const latest=await row(id,member);
   if(bound.meta?.changes!==1||!latest||latest.invalidated||!["created","failed","cancelled"].includes(latest.state)||!sameSplit(o,(await offer(env,await eligible(id,member)))||{}))throw notAvailable();
   return {checkoutUrl:result.checkoutUrl};
  },
  async refresh(member,id){
   if(!canRead(env)||!validIntroId(id))throw notAvailable();
   const o=await row(id,member);
   if(!o)throw notAvailable();
   if(!o.order_id)return statusValue(o);
   const c=registration(env);
   if(!sameRegistration(o,c))throw notAvailable();
   const v=await signedPost(c,"/v1/status",{reference:o.reference});
   if(v?.reference!==o.reference||v?.orderId!==o.order_id||v.agentPayoutStatus!=="unverified"||!matchesSplit(storedSplit(o),v))throw new ApiError(409,"Build Wave order did not match.");
   if(v.status!=="created")await apply(c,v);
   return statusValue(await row(id,member));
  },
  async receive(request){
   if(!canDrain(env))return new Response(null,{status:404,headers:noStore});
   try{
    const c=registration(env),time=request.headers.get("x-time");
    if(request.method!=="POST"||new URL(request.url).pathname!==callbackPath||
     request.headers.get("x-project")!==c.project||!/^\d{13}$/.test(time||"")||Math.abs(Date.now()-Number(time))>60000)
     return new Response(null,{status:401,headers:noStore});
    const reader=request.body?.getReader();
    if(!reader)return new Response(null,{status:400,headers:noStore});
    const chunks=[];let length=0;
    for(;;){const next=await reader.read();if(next.done)break;length+=next.value.byteLength;
      if(length>8192){await reader.cancel();return new Response(null,{status:413,headers:noStore});}chunks.push(next.value);}
    const bytes=new Uint8Array(length);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
    const raw=new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(bytes);
    if(!await verify(c.callback,canonical(c.project,time,callbackPath,raw),request.headers.get("x-signature")))
     return new Response(null,{status:401,headers:noStore});
    const v=JSON.parse(raw);
    await apply(c,v);
    return new Response(null,{status:204,headers:{...noStore,"x-ack":await sign(c.callback,"ack:"+v.eventId)}});
   }catch{return new Response(null,{status:409,headers:noStore});}
  }
 };
}
