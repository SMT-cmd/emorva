// Dormant Pages handler. Its only transport target is an invalid Internet domain
// handled by an explicitly injected synthetic test binding. No live integration.
import {authenticateDirectTestEvent} from "./direct-payment-draft.js";
import {makeCashWalletTestRail} from "./cash-wallet-test-rail.js";
import {getWebsiteMember} from "./website-member.js";

const mockUrl="https://emorva-wallet-transport.invalid";
const refRe=/^wf-test-[A-Za-z0-9_-]{16,80}$/;
const merchantRe=/^emorva-test-[A-Za-z0-9_-]{3,80}$/;
const out=(body,status=200)=>Response.json(body,{status,headers:{"cache-control":"no-store"}});
const query=(db,sql,...params)=>db.prepare(sql).bind(...params);
function permitted(req,env) {
 const u=new URL(req.url);
 return env.EMORVA_WALLET_TEST_ENABLED==="true" &&
  env.EMORVA_WALLET_TEST_ENV==="isolated" && merchantRe.test(env.EMORVA_WALLET_TEST_MERCHANT) &&
  /^https:\/\/emorva-wallet-test-[a-z0-9-]+\.pages\.dev$/.test(u.origin) &&
  u.origin===env.EMORVA_WALLET_TEST_ORIGIN &&
  typeof env.WALLET_CASH_TEST_DB?.prepare==="function" && env.WALLET_CASH_TEST_DB!==env.DB &&
  typeof env.WALLET_TEST_TRANSPORT?.fetch==="function";
}
async function rawBounded(request,max) {
 const stream=request.body?.getReader();
 if(!stream)return null;
 const chunks=[];
 let length=0;
 while(true){
  const {done,value}=await stream.read();
  if(done)break;
  length+=value.length;
  if(length>max){await stream.cancel();return null;}
  chunks.push(value);
 }
 if(length===0)return null;
 const joined=new Uint8Array(length);let offset=0;
 for(const c of chunks){joined.set(c,offset);offset+=c.length;}
 return joined;
}
const transport=(env,path,options={})=>env.WALLET_TEST_TRANSPORT.fetch(new Request(mockUrl+path,{
 ...options,headers:{"content-type":"application/json","x-emorva-test-merchant":env.EMORVA_WALLET_TEST_MERCHANT}
}));
const same=(a,b,fields)=>fields.every(k=>a?.[k]!==undefined&&a[k]===b?.[k]);
export function makeCashWalletTestHandler({now=Date.now,newRef=()=>crypto.randomUUID()}={}) {
 return async (request,env)=>{
  if(!permitted(request,env))return out({error:"Unavailable."},404);
  const db=env.WALLET_CASH_TEST_DB,merchant=env.EMORVA_WALLET_TEST_MERCHANT;
  const rail=makeCashWalletTestRail({db,merchantScope:merchant,runMode:"isolated-test",
   referenceFactory:()=>"wf-test-"+newRef(),verifyEvent:async record=>record});
  try {
   const url=new URL(request.url);
   if(url.searchParams.get("action")==="event"){
    const raw=await rawBounded(request,256*1024);
    let keys=[];
    try{keys=JSON.parse(env.EMORVA_WALLET_TEST_SIGNING_KEYS||"[]")}catch{}
    const event=raw&&await authenticateDirectTestEvent(raw,request.headers.get("paystack-signature"),keys,Math.floor(now()/1000));
    if(!event)return out({error:"Unverified event."},401);
    const kind=({"charge.success":"success","refund.processed":"refund","charge.dispute.create":"chargeback"})[event.event];
    const v=event.data;
    if(!kind||!refRe.test(v?.reference??"")||v.merchantScope!==merchant)return out({status:"ignored"});
    const begun=await query(db,"SELECT 1 FROM wallet_cash_test_hosted_attempt WHERE reference=?",v.reference).first();
    if(!begun)return out({status:"ignored"});
    const verified=await transport(env,"/verify/"+encodeURIComponent(v.reference)+"?kind="+kind);
    if(!verified.ok)return out({error:"Verification pending."},503);
    const checked=await verified.json();
    if(checked?.kind!==kind||!same(v,checked,["domain","merchantScope","reference","transactionId","customerCode","amountKobo","currency","paidMs"]))
     return out({error:"Verification mismatch."},409);
    if(kind!=="success"&&!same(v,checked,["eventIdentity","isFullReversal"]))return out({error:"Verification mismatch."},409);
    const r=await rail.accept(checked);
    return out({status:r.state});
   }
   if(request.headers.has("authorization")||request.headers.get("origin")!==url.origin)return out({error:"Sign in on this website."},403);
   // Read website session only against the dedicated synthetic DB; never the regular DB.
   const member=await getWebsiteMember(request,{...env,DB:db});
   if(member?.status!=="active"||member.adult_assurance_status!=="passed")return out({error:"Eligible sign-in required."},401);
   const raw=await rawBounded(request,512);
   if(!raw)return out({error:"Invalid request."},400);
   let body;
   try{body=JSON.parse(new TextDecoder().decode(raw));}catch{return out({error:"Invalid request."},400);}
   if(!body||typeof body!=="object"||Array.isArray(body)||
      Object.keys(body).some(k=>!["action","amountKobo","reference"].includes(k)))return out({error:"Invalid request."},400);
   if(body.action==="quote"){
    if(!Number.isSafeInteger(body.amountKobo)||body.amountKobo<1||body.amountKobo>10_000_000)
     return out({error:"Invalid top-up amount."},400);
    const customer=await query(db,"SELECT provider_customer FROM wallet_cash_test_customer WHERE merchant_scope=? AND member_id=?",merchant,member.id).first();
    if(!customer)return out({error:"Test customer unavailable."},404);
    return out({status:"quoted_test_only",...await rail.quote({memberId:member.id,customerCode:customer.provider_customer,isAssuredActive:true},body.amountKobo,now())});
   }
   if(body.action!=="begin"||!refRe.test(body.reference??""))return out({error:"Invalid request."},400);
   const q=await query(db,`SELECT q.* FROM wallet_cash_test_quote q JOIN wallet_cash_test_customer c
    ON c.member_id=q.member_id AND c.merchant_scope=q.merchant_scope AND c.provider_customer=q.provider_customer
    WHERE q.reference=? AND q.member_id=? AND q.merchant_scope=?`,body.reference,member.id,merchant).first();
   if(!q||q.expires_ms<=now())return out({error:"Quote unavailable."},409);
   if(await query(db,"SELECT 1 FROM wallet_cash_test_hold WHERE reference=?",q.reference).first())return out({error:"Quote held."},409);
   // Record one stable attempt before transport. The mock adapter must deduplicate
   // concurrent initialization/retries using the immutable reference.
   await query(db,"INSERT INTO wallet_cash_test_hosted_attempt VALUES(?) ON CONFLICT DO NOTHING",q.reference).run();
   const r=await transport(env,"/initialize",{method:"POST",body:JSON.stringify({
    reference:q.reference,amountKobo:q.amount_kobo,currency:"NGN",customerCode:q.provider_customer
   })});
   const ack=r.ok?await r.json():null;
   if(ack?.reference!==q.reference||ack.domain!=="test"||ack.merchantScope!==merchant)return out({error:"Test checkout not ready."},503);
   return out({status:"initialized_test_only",reference:q.reference,amountKobo:q.amount_kobo,currency:"NGN"});
  } catch {return out({error:"Test wallet unavailable."},503);}
 };
}
