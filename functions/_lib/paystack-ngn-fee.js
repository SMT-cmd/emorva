/** Paystack standard Nigerian local collection, not terminal/DVA/education pricing.
 * https://support.paystack.com/en/articles/2130306
 * Rounding is an explicit preview assumption: round the percentage up to a kobo
 * and choose the smallest gross amount that yields the exact base. A merchant
 * sandbox must establish the provider's actual rounding and field semantics.
 */
export const NGN_LOCAL_FEE_POLICY="paystack_ngn_local_v1";
const CAP=200000n, FLAT=10000n, THRESHOLD=250000n;
const valid=n=>Number.isSafeInteger(n)&&n>0;
const ceilDiv=(a,b)=>(a+b-1n)/b;
function railFee(gross) {
 const fee=ceilDiv(gross*15n,1000n)+(gross<THRESHOLD?0n:FLAT);
 return fee>CAP?CAP:fee;
}
export function quotePaystackLocalFee(baseKobo,config){
 if(!valid(baseKobo)||BigInt(baseKobo)+CAP>BigInt(Number.MAX_SAFE_INTEGER)||
   config?.policy!==NGN_LOCAL_FEE_POLICY||config.currency!=="NGN"||config.channel!=="bank_transfer"||
   (config.collectionMode!=="provider_auto"&&config.collectionMode!=="app_markup")||
   config.dashboardPassFees!==(config.collectionMode==="provider_auto"))
  throw new Error("An explicitly reviewed domestic Paystack fee mode is required.");
 const base=BigInt(baseKobo);
 let low=ceilDiv(base*1000n,985n);
 let gross=low<THRESHOLD?low:ceilDiv((base+FLAT)*1000n,985n);
 if(gross>base+CAP)gross=base+CAP;
 const fee=railFee(gross);
 if(gross-fee!==base)throw new Error("Provider fee quote could not be reconciled.");
 const auto=config.collectionMode==="provider_auto";
 return Object.freeze({baseKobo,processingFeeKobo:Number(fee),totalKobo:Number(gross),
  initializeKobo:auto?baseKobo:Number(gross),currency:"NGN",channel:"bank_transfer",
  collectionMode:config.collectionMode,policy:NGN_LOCAL_FEE_POLICY});
}
// Only these exact evidence semantics are permitted; a different sandbox shape
// must be reviewed and explicitly introduced in another version.
export function paymentMatchesPaystackLocalFee(quote,signedEventData,verificationData,mode){
 if(!quote||(mode!=="test"&&mode!=="live"))return false;
 const matches=d=>d?.domain===mode&&d.currency===quote.currency&&d.channel===quote.channel&&
  d.amount===quote.totalKobo&&d.fees===quote.processingFeeKobo;
 return matches(signedEventData)&&matches(verificationData)&&
  verificationData.requested_amount===quote.initializeKobo&&
  (signedEventData.requested_amount==null||signedEventData.requested_amount===quote.initializeKobo);
}
/** Network-free preparation for provider API clients, with live independently
 * closed unless the exact merchant+mode+fee basis has been sandbox-reviewed.
 * No outbound transport or secrets are part of this adapter.
 */
export function reviewedPaystackCheckoutFee({baseKobo,config,mode,merchantReview}){
 if(mode!=="test"&&mode!=="live")throw new Error("Unknown Paystack mode.");
 if(mode==="live"&&(
  merchantReview?.enabled!==true||merchantReview?.merchantId!==config?.merchantId||
  typeof config?.merchantId!=="string"||!config.merchantId||
  merchantReview?.sandboxFeeEvidence!=="verified"||
  merchantReview?.collectionMode!==config.collectionMode||
  merchantReview?.policy!==NGN_LOCAL_FEE_POLICY||merchantReview?.mode!=="live"))
  throw new Error("Live Paystack fee handling is not authorized.");
 return quotePaystackLocalFee(baseKobo,config);
}
