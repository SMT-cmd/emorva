import {ApiError,bodyJson,responseError} from "../_lib/auth.js";
import {requireOperator} from "../_lib/operations-access.js";
import {sameOrigin} from "../_lib/telegram-web-session.js";
import {createWebCreditRecovery} from "../_lib/web-credit-recovery.js";

const headers={
 "cache-control":"private, no-store, max-age=0",
 "cross-origin-resource-policy":"same-origin",
 "referrer-policy":"no-referrer",
 "vary":"Cookie"
};
const reply=data=>Response.json(data,{headers});
function conceal(error){
 const response=responseError(error);
 for(const [key,value] of Object.entries(headers))response.headers.set(key,value);
 return response;
}
async function principal(request,env){
 if(env.FINANCE_OPERATIONS_ENABLED!=="true")throw new ApiError(404,"Finance operations unavailable.");
 const operator=await requireOperator(request,env,"finance");
 return {channel:"website",memberId:operator.memberId};
}
export async function onRequestGet({request,env}){
 try{
  const finance=await principal(request,env), recovery=createWebCreditRecovery(env);
  const receipt=new URL(request.url).searchParams.get("receipt");
  const [charges,exceptions,buildWaveReview]=await Promise.all([recovery.reviewQueue(finance,receipt),recovery.exceptions(finance),recovery.buildWaveReview(finance)]);
  const paystackReview=env.EMORVA_PAYSTACK_INTRO_SCHEMA==="ready"?(await env.DB.prepare("SELECT reference,state,amount_minor AS amountMinor,platform_amount_minor AS platformGrossMinor,requester_agent_amount_minor AS requesterAllocationMinor,recipient_agent_amount_minor AS recipientAllocationMinor,provider_transaction_id AS providerTransactionId,paid_ms AS paidMs,verified_ms AS verifiedMs,fees_minor AS providerFeesMinor,released_at AS releasedAt,review_reason AS reviewReason FROM staged_intro_paystack_orders ORDER BY created_ms DESC LIMIT 100").bind().all()).results.map(o=>({...o,agentPayoutStatus:"unverified"})):null;
  return reply({charges,exceptions,...(buildWaveReview===null?{}:{buildWaveReview}),...(paystackReview===null?{}:{paystackReview}),reversalsEnabled:env.WEBSITE_CREDIT_REVERSALS_ENABLED==="true"});
 }catch(error){return conceal(error);}
}
export async function onRequestPost({request,env}){
 try{
  const finance=await principal(request,env);
  sameOrigin(request);
  if(env.WEBSITE_CREDIT_REVERSALS_ENABLED!=="true")throw new ApiError(503,"Credit reversals are unavailable.");
  const {spendId,caseRef,reason,reviewed}=await bodyJson(request,1200);
  if(reviewed!==true)throw new ApiError(400,"Confirm the support case and original wallet-credit charge before reversing it.");
  return reply(await createWebCreditRecovery(env).reverse(finance,{spendId,caseRef,reason}));
 }catch(error){return conceal(error);}
}
