// Pure test adapter: never authenticates a webhook on its own, calls Paystack,
// performs customer lookups, starts payment, touches databases or awards stock.
// Caller must use authenticating and verifying server adapters independently.
import {paymentMatchesPaystackLocalFee,quotePaystackLocalFee} from "./paystack-ngn-fee.js";
const refOk=x=>typeof x==="string"&&/^stk-test-[a-zA-Z0-9.=-]{16,70}$/.test(x);
const merchantOk=x=>typeof x==="string"&&/^[0-9]{1,20}$/.test(x);
const customerOk=x=>typeof x==="string"&&/^CUS_[a-zA-Z0-9]{6,50}$/.test(x);
const reviewed=x=>typeof x==="string"&&/^[a-zA-Z0-9_-]{6,70}$/.test(x);
const clean=x=>x===null||(x!==null&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===0);
const epoch=x=>typeof x==="string"&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/.test(x)?Date.parse(x):NaN;
const reject=reason=>Object.freeze({status:"fixture_review",reason,mayIssueStock:false});
export function observeAgentStockTestEvidence({binding,quote,authenticated,verified,clock=Date.now}={}){
 const merchant=binding?.merchantId;
 if(binding?.enabled!==true||binding.mode!=="test"||binding.project!=="emorva-paystack-sandbox"||
  !merchantOk(merchant)||!reviewed(binding.reviewRef)||
  !(/^[0-9a-f]{64}$/.test(binding.credentialFingerprint??"")))return reject("merchant_binding");
 if(quote?.merchantId!==merchant||quote.mode!=="test"||quote.purpose!=="agent_stock"||
  !refOk(quote.reference)||!customerOk(quote.customerCode)||quote.baseKobo!==1_000_000||
  !Number.isSafeInteger(quote.openedMs)||!Number.isSafeInteger(quote.expiresMs)||quote.openedMs<=0||
  quote.expiresMs<=quote.openedMs||quote.expiresMs-quote.openedMs>900000)return reject("owned_quote");
 // Trust these scope/type attestations only when emitted by separate
 // server-owned adapters, never from a member payload or raw event metadata.
 if(authenticated?.proof!=="authenticated_raw_test_event"||
  verified?.proof!=="independent_test_verify"||authenticated.merchantId!==merchant||
  verified.merchantId!==merchant||authenticated.mode!=="test"||verified.mode!=="test"||
  verified.credentialFingerprint!==binding.credentialFingerprint||
  authenticated.event?.event!=="charge.success")return reject("proof_scope");
 const event=authenticated.event.data,v=verified.data;
 const exact=d=>d?.reference===quote.reference&&d.domain==="test"&&d.status==="success"&&
   Number.isSafeInteger(d.id)&&d.id>0&&d.customer?.customer_code===quote.customerCode;
 if(!exact(event)||!exact(v)||event.id!==v.id)return reject("capture_binding");
 const paid=epoch(v.paid_at??v.paidAt), signedPaid=epoch(event.paid_at??event.paidAt),now=clock();
 if(!Number.isSafeInteger(now)||!Number.isSafeInteger(paid)||paid!==signedPaid||
   paid<quote.openedMs||paid>quote.expiresMs||paid>now)return reject("capture_time");
 const noSplit=d=>(d.split_code==null||d.split_code==="")&&
  (!Object.hasOwn(d,"split")||clean(d.split))&&(!Object.hasOwn(d,"subaccount")||clean(d.subaccount));
 if(!noSplit(event)||!Object.hasOwn(v,"split")||!Object.hasOwn(v,"subaccount")||!noSplit(v))
  return reject("company_collection");
 let pricing;
 try{pricing=quotePaystackLocalFee(quote.baseKobo,binding.feeConfig);}catch{return reject("fee_config");}
 if(!paymentMatchesPaystackLocalFee(pricing,event,v,"test"))return reject("fee_evidence");
 // Evidence is deliberately not the stock-issuing adapter shape. Require a
 // separate authoritative app/DB operation after production rollout approval.
 return Object.freeze({status:"test_company_capture_observed",mode:"test",merchantId:merchant,reference:quote.reference,
  providerId:v.id,paidMs:paid,principalKobo:pricing.baseKobo,grossKobo:pricing.totalKobo,
  feeKobo:pricing.processingFeeKobo,stockUnitsPreview:50000,settlementProven:false,mayIssueStock:false});
}
