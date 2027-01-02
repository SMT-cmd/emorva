import {agentReleaseEnv} from "./agent-release-config.js";
import {payoutRecruiterReady} from "./paystack-agent-bindings.js";
import {agentNetworkEnabled,scopedConnection,outsideSurchargeMinor} from "./agent-network.js";
import {ApiError} from "./auth.js";
import {approvedCashPrice} from "./intro-cash-pricing.js";
import {introExchangeEnabled,validIntroId} from "./intro-exchange.js";
import {introductionContactsEnabled} from "./introduction-contacts.js";
import {isDirectConnectionFounder} from "./founder-direct-connections.js";
import {paystackAvailable,paystackCredentials,initializePaystack,verifyPaystack,verifyPaystackSubaccount,assertPaystackCapture,paystackEventIdentity} from "./paystack-direct.js";
const splitTable="staged_intro_paystack_orders",manualTable="staged_intro_manual_orders";
export const manualIntroInstalled=env=>agentReleaseEnv(env,"EMORVA_PAYSTACK_INTRO_MANUAL_SCHEMA")==="ready";
const manualIntroOpen=env=>manualIntroInstalled(env)&&payoutRecruiterReady(env)&&env.EMORVA_PAYSTACK_AGENT_BINDINGS_SCHEMA==="ready"&&agentReleaseEnv(env,"EMORVA_PAYSTACK_INTRO_MANUAL_COLLECTION")==="approved"&&agentReleaseEnv(env,"EMORVA_PAYSTACK_INTRO_MANUAL_OWNER_APPROVAL")==="approved"&&agentReleaseEnv(env,"EMORVA_PAYSTACK_INTRO_MANUAL_PROVIDER_APPROVAL")==="approved";
const tableFor=o=>o.manual?manualTable:splitTable;
const prefix="emorva-direct-intro-";
const callback="https://emorva.afrinethub.com.ng/intro-payment-return";
const no=()=>new ApiError(409,"This introduction cannot be paid now.");
const emailOK=x=>typeof x==="string"&&x.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x);
const codeOK=x=>typeof x==="string"&&/^ACCT_[A-Za-z0-9]{6,50}$/.test(x);
const encoder=new TextEncoder();
const hex=x=>Array.from(new Uint8Array(x),v=>v.toString(16).padStart(2,"0")).join("");
export const directIntroInstalled=env=>env.EMORVA_PAYSTACK_INTRO_SCHEMA==="ready";
export const directIntroOpen=env=>directIntroInstalled(env)&&env.EMORVA_DIRECT_CONNECTIONS_ENABLED==="true"&&
 env.EMORVA_DIRECT_FOUNDER_SCHEMA==="ready"&&env.EMORVA_PAYSTACK_INTRO_COLLECTION==="approved"&&env.EMORVA_PAYSTACK_INTRO_SPLIT==="approved"&&
 paystackAvailable(env)&&typeof env.EMORVA_PAYSTACK_WEBHOOK_SECRET==="string"&&env.EMORVA_PAYSTACK_WEBHOOK_SECRET.startsWith("whsec_")&&
 introExchangeEnabled(env)&&introductionContactsEnabled(env);
export const manualIntroAvailable=env=>directIntroOpen(env)&&manualIntroOpen(env);
async function mapping(env,eligible){
 if(env.EMORVA_PAYSTACK_AGENT_BINDINGS_SCHEMA==="ready"){
  const find=id=>env.DB.prepare("SELECT * FROM staged_paystack_agent_verified WHERE agent_id=?").bind(id).first();
  const a=await find(eligible.requester_agent),b=await find(eligible.recipient_agent);
  if(!a||!b)return null;
  return {requesterSubaccount:a.subaccount,recipientSubaccount:a.agent_id===b.agent_id?null:b.subaccount,requesterBeneficiary:a,recipientBeneficiary:b};
 }
 if(env.EMORVA_PAYSTACK_LEGACY_AGENT_MAP!=="approved")return null;
 let all;
 try{all=JSON.parse(env.EMORVA_PAYSTACK_AGENT_SUBACCOUNTS_JSON||"[]");}catch{return null;}
 if(!Array.isArray(all)||all.length>10000||all.some(r=>!r||typeof r.agentId!=="string"||!codeOK(r.subaccount))||
 new Set(all.map(r=>r.agentId)).size!==all.length||new Set(all.map(r=>r.subaccount)).size!==all.length)return null;
 const a=all.find(r=>r.agentId===eligible.requester_agent),b=all.find(r=>r.agentId===eligible.recipient_agent);
 if(!a||!b)return null;
 return {requesterSubaccount:a.subaccount,recipientSubaccount:a.agentId===b.agentId?null:b.subaccount};
}
const split=o=>o.manual?null:({type:"flat",bearer_type:"account",subaccounts:[{subaccount:o.requester_subaccount,share:o.requester_agent_amount_minor},...(o.recipient_subaccount?[{subaccount:o.recipient_subaccount,share:o.recipient_agent_amount_minor}]:[])]});
const labels=o=>o?.state==="success"&&!o.released_at?"review":o?.state==="initializing"?"pending":o?.state||null;
const status=o=>({state:labels(o),reserved:!!o,reference:o?.reference||null});
const same=(o,p)=>o.amount_minor===p.amount&&o.pricing_version===p.pricingVersion&&o.split_kind===p.splitKind&&
 o.requester_agent===p.requesterAgent&&o.recipient_agent===p.recipientAgent&&o.requester_subaccount===p.requesterSubaccount&&
 o.recipient_subaccount===p.recipientSubaccount&&o.requester_agent_amount_minor===p.requesterAgentAmountMinor&&
 o.recipient_agent_amount_minor===p.recipientAgentAmountMinor&&o.platform_amount_minor===p.platformAmountMinor;
async function emailHash(env,reference,email){
 const k=await crypto.subtle.importKey("raw",encoder.encode(env.EMORVA_PAYSTACK_SECRET_KEY),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 return hex(await crypto.subtle.sign("HMAC",k,encoder.encode("emorva-direct-receipt\n"+reference+"\n"+email.trim().toLowerCase())));
}
export function createPaystackIntroduction(env,fetcher=fetch){
 const recruiterSplit=payoutRecruiterReady(env);
 const eligibleView=recruiterSplit?"staged_intro_paystack_split_eligible":"staged_intro_build_wave_split_eligible";
 const currentMapping=recruiterSplit?" AND s.requester_subaccount=o.requester_subaccount AND s.recipient_subaccount IS o.recipient_subaccount":"";
 const q=(s,...a)=>env.DB.prepare(s).bind(...a);
 const row=async(id,m)=>{
  const read=table=>q("SELECT o.*,? AS manual FROM "+table+" o JOIN members m ON m.id=o.payer_id WHERE o.connection_id=? AND o.payer_id=? AND m.status='active' AND m.adult_assurance_status='passed'",table===manualTable?1:0,id,m).first();
  return await read(splitTable)||manualIntroInstalled(env)&&await read(manualTable)||null;
 };
 const eligible=(id,m,view=eligibleView)=>q("SELECT s.*,i.expires_at FROM "+view+" s JOIN introduction_requests i ON i.id=s.id WHERE s.id=? AND s.requester_id=? AND NOT EXISTS(SELECT 1 FROM staged_intro_build_wave_orders o WHERE o.connection_id=s.id)",id,m).first();
 const offer=async (id,m,existing=null)=>{
  if(!directIntroOpen(env)||await isDirectConnectionFounder(env,m))return null;
  let e=existing?.manual?null:await eligible(id,m);
  let manual=Boolean(existing?.manual);
  if(!e&&manualIntroAvailable(env)){e=await eligible(id,m,"staged_intro_manual_eligible");manual=Boolean(e);}
  const terms=await approvedCashPrice(env,e);
  if(!terms||!e||!await scopedConnection(env,id,m))return null;
  if(agentNetworkEnabled(env)){
   const pricing=await q("SELECT cross_total_minor-same_total_minor AS surcharge FROM staged_intro_cash_pricing_versions WHERE id=?",terms.pricingVersion).first();
   if(pricing?.surcharge!==outsideSurchargeMinor)return null;
  }
  const map=manual?{requesterSubaccount:null,recipientSubaccount:null}:await mapping(env,e);
  if(!map)return null;
  if(manual&&!(terms.amount===500000&&terms.requesterAgentAmountMinor===450000&&terms.recipientAgentAmountMinor===0&&terms.platformAmountMinor===50000||terms.amount===700000&&terms.requesterAgentAmountMinor===315000&&terms.recipientAgentAmountMinor===315000&&terms.platformAmountMinor===70000))return null;
  return {...terms,...map,manual,requesterAgent:e.requester_agent,recipientAgent:e.recipient_agent,expiresMs:Date.parse(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(e.expires_at)?e.expires_at.replace(" ","T")+"Z":e.expires_at)};
 };
 async function subaccountsOK(p){
  return p.manual||await verifyPaystackSubaccount(env,p.requesterSubaccount,fetcher,p.requesterBeneficiary)&&(!p.recipientSubaccount||await verifyPaystackSubaccount(env,p.recipientSubaccount,fetcher,p.recipientBeneficiary));
 }
 async function hold(o,reason){
  await q("UPDATE "+tableFor(o)+" SET state='review',review_reason=? WHERE reference=? AND state<>'refunded'",reason,o.reference).run();
 }
 async function capture(o,data){
  const table=tableFor(o),view=o.manual?"staged_intro_manual_eligible":eligibleView,mapping=o.manual?"":currentMapping;
  let proof;
  try{proof=assertPaystackCapture(data,{reference:o.reference,amount:o.amount_minor,createdMs:o.created_ms,split:split(o)});}
  catch{await hold(o,"provider_capture_mismatch");throw no();}
  if(o.provider_transaction_id&&o.provider_transaction_id!==proof.transactionId){await hold(o,"provider_transaction_mismatch");throw no();}
  // Atomically bind capture to exact reservation before making a disclosure.
  // The release trigger re-checks the currently active consent, blocking, agents and expiry.
  try{
   await q("UPDATE "+table+" AS o SET provider_transaction_id=?,paid_ms=?,verified_ms=?,fees_minor=?,state=CASE WHEN o.state='review' OR o.invalidated=1 OR ?<o.created_ms OR ?>=o.expires_ms OR NOT EXISTS(SELECT 1 FROM "+view+" s WHERE s.id=o.connection_id AND s.requester_id=o.payer_id AND s.requester_agent=o.requester_agent AND s.recipient_agent=o.recipient_agent"+mapping+") THEN 'review' ELSE 'success' END,review_reason=CASE WHEN o.state='review' THEN o.review_reason ELSE NULL END WHERE reference=? AND state IN ('initializing','pending','created','review') AND (provider_transaction_id IS NULL OR provider_transaction_id=?)",
    proof.transactionId,proof.paidMs,proof.verifiedMs,proof.feesMinor,proof.paidMs,proof.paidMs,o.reference,proof.transactionId).run();
   await q("UPDATE "+table+" SET released_at=datetime('now') WHERE reference=? AND state='success' AND released_at IS NULL",o.reference).run();
  }catch{await hold(o,"release_conflict");throw no();}
 }
 async function refreshRow(o,expectedTransactionId){
  if(!paystackCredentials(env))throw new ApiError(503,"Payment verification unavailable.");
  const data=await verifyPaystack(env,o.reference,fetcher);
  if(data.status!=="success"){if(o.manual&&["reversed","refunded"].includes(data.status))await hold(o,"provider_reversal_reported");return;}
  if(expectedTransactionId&&String(data.id)!==expectedTransactionId){await hold(o,"event_transaction_mismatch");throw no();}
  if(o.state==="success"&&o.released_at){
   let proof;try{proof=assertPaystackCapture(data,{reference:o.reference,amount:o.amount_minor,createdMs:o.created_ms,split:split(o)});}catch(e){if(o.manual)await hold(o,"provider_capture_mismatch");throw e;}
   if(proof.transactionId!==o.provider_transaction_id){await hold(o,"provider_transaction_mismatch");throw no();}
   return;
  }
  if(o.state!=="refunded")await capture(o,data);
 }
 return {
  has:async (m,id)=>directIntroInstalled(env)&&!!await row(id,m),
  async quote(m,id){
   if(!validIntroId(id))throw no();
   if(!directIntroInstalled(env))return {amountMinor:null,...status(null)};
   const o=await row(id,m);
   if(o)return {amountMinor:o.state==="pending"&&o.checkout_url&&!o.invalidated?o.amount_minor:null,...status(o)};
   const p=await offer(id,m),available=Boolean(p&&await subaccountsOK(p));
   return {amountMinor:available?p.amount:null,...status(null),...(!available?{unavailableReason:!directIntroOpen(env)?"provider_approval":await eligible(id,m,manualIntroInstalled(env)?"staged_intro_manual_eligible":"staged_intro_build_wave_split_eligible")?"agent_payout":"eligibility"}:{})};
  },
  async checkout(m,{id,confirmed,amountMinor,email}){
   if(!directIntroOpen(env)||!validIntroId(id)||confirmed!==true||!emailOK(email))throw no();
   const existing=await row(id,m);
   const p=await offer(id,m,existing);
   if(!p||p.amount!==amountMinor||!await subaccountsOK(p))throw no();
   const table=p.manual?manualTable:splitTable,view=p.manual?"staged_intro_manual_eligible":eligibleView,mapping=p.manual?"":currentMapping;
   const now=Date.now(),reference=prefix+crypto.randomUUID();
   if(!Number.isSafeInteger(p.expiresMs)||p.expiresMs<=now)throw no();
   if(!existing)await q("INSERT OR IGNORE INTO "+table+" (connection_id,payer_id,reference,amount_minor,merchant,requester_agent,recipient_agent,pricing_version,split_kind,requester_agent_amount_minor,recipient_agent_amount_minor,platform_amount_minor,requester_subaccount,recipient_subaccount,email_hash,created_ms,expires_ms) VALUES(?,?,?,?,'2159180',?,?,?,?,?,?,?,?,?,?,?,?)",
    id,m,reference,p.amount,p.requesterAgent,p.recipientAgent,p.pricingVersion,p.splitKind,p.requesterAgentAmountMinor,p.recipientAgentAmountMinor,p.platformAmountMinor,p.requesterSubaccount,p.recipientSubaccount,await emailHash(env,reference,email),now,p.expiresMs).run();
   const o=await row(id,m);
   if(!o||Boolean(o.manual)!==p.manual||o.invalidated||!same(o,p)||o.email_hash!==await emailHash(env,o.reference,email)||o.expires_ms<=now)throw no();
   // One initialization claim only. A network-ambiguous attempt cannot create a second charge.
   if(o.state==="pending"&&o.checkout_url)return {checkoutUrl:o.checkout_url};
   const claim=crypto.randomUUID();
   const claimed=await q("UPDATE "+table+" AS o SET state='initializing',processor_claim=? WHERE reference=? AND state='created' AND invalidated=0 AND EXISTS(SELECT 1 FROM "+view+" s WHERE s.id=? AND s.requester_id=? AND s.requester_agent=o.requester_agent AND s.recipient_agent=o.recipient_agent"+mapping+")",claim,o.reference,id,m).run();
   if(claimed.meta?.changes!==1)throw no();
   const initialized=await initializePaystack(env,{reference:o.reference,amount:o.amount_minor,email,callbackUrl:callback,split:split(o)},fetcher);
   const bound=await q("UPDATE "+table+" SET checkout_url=?,state='pending' WHERE reference=? AND processor_claim=? AND state='initializing' AND invalidated=0",initialized.checkoutUrl,o.reference,claim).run();
   if(bound.meta?.changes!==1||!await offer(id,m,o))throw no();
   return {checkoutUrl:initialized.checkoutUrl};
  },
  async refresh(m,id){
   if(!validIntroId(id)||!directIntroInstalled(env))throw no();
   const o=await row(id,m);
   if(!o)throw no();
   if(!["created","refunded"].includes(o.state))await refreshRow(o);
   return status(await row(id,m));
  },
  async receive(event){
   if(!directIntroInstalled(env))return false;
   const identity=paystackEventIdentity(event);
   if(!identity)return false;
   let o=null;
   const find=async table=>{let r=null;const fields="SELECT *,? AS manual FROM "+table;const m=table===manualTable?1:0;if(identity.reference?.startsWith(prefix))r=await q(fields+" WHERE reference=?",m,identity.reference).first();return r||await q(fields+" WHERE provider_transaction_id=?",m,identity.transactionId).first();};
   o=await find(splitTable)||manualIntroInstalled(env)&&await find(manualTable)||null;
   if(!o)return false;
   if(identity.reference&&o.reference!==identity.reference||identity.transactionId&&o.provider_transaction_id&&o.provider_transaction_id!==identity.transactionId)throw no();
   if(event.event==="charge.success")await refreshRow(o,identity.transactionId);
   else await hold(o,"signed_refund_or_dispute_event");
   return true;
  },
 };
}
