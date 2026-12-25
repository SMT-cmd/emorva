import {ApiError,bodyJson,responseError} from "../_lib/auth.js";
import {founderAccess} from "../_lib/founder-access.js";
import {sameOrigin} from "../_lib/telegram-web-session.js";
import {rewardReviewEnabled,loadRewardReview,saveRewardReview} from "../_lib/crown-agent-surplus.js";
const headers={"cache-control":"private, no-store","vary":"Cookie","referrer-policy":"no-referrer"};
const reply=value=>Response.json(value,{headers});
const errorReply=error=>{const r=responseError(error);Object.entries(headers).forEach(([k,v])=>r.headers.set(k,v));return r;};
async function owner(request,env){
 if(!rewardReviewEnabled(env))throw new ApiError(404,"Private reward review is unavailable.");
 if(request.headers.has("authorization"))throw new ApiError(403,"Sign in as the founder.");
 const result=await founderAccess(request,env);
 if(!result?.memberId)throw new ApiError(403,"Sign in as the founder.");
 return result.memberId;
}
export async function onRequestGet({request,env}){
 try{
  await owner(request,env);
  const url=new URL(request.url), now=Date.now();
  const {db,round,rules,orders,sourceDigest}=await loadRewardReview({env,origin:url.origin,roundId:url.searchParams.get("round"),now});
  const old=await db.prepare(`SELECT id,created_ms,source_digest,result_json FROM crown_agent_surplus_reviews
      WHERE round_id=? ORDER BY created_ms DESC LIMIT 1`).bind(round.id).first();
  return reply({round:round.id,rulesDigest:rules.digest,rulesContent:rules.content,sourceDigest,
   orders:orders.map(o=>({reference:o.reference,state:o.state,amountMinor:o.amount_minor,provider:o.provider,providerReference:o.provider_ref})),
   previous:old?{id:old.id,created:old.created_ms,stale:old.source_digest!==sourceDigest,
     status:JSON.parse(old.result_json).status, payable:false}:null,provisionalOnly:true});
 }catch(e){return errorReply(e)}
}
export async function onRequestPost({request,env}){
 try{
  const founderId=await owner(request,env);
  sameOrigin(request);
  const input=await bodyJson(request,850000);
  return reply(await saveRewardReview({env,origin:new URL(request.url).origin,founderId,input}));
 }catch(e){return errorReply(e)}
}
