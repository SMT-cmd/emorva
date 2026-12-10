import {ApiError,responseError} from "../_lib/auth.js";
import {getWebsiteMember} from "../_lib/website-member.js";
import {createWebCreditRecovery} from "../_lib/web-credit-recovery.js";

const headers={
 "cache-control":"private, no-store, max-age=0",
 "cross-origin-resource-policy":"same-origin",
 "referrer-policy":"no-referrer",
 "vary":"Cookie"
};

export async function onRequestGet({request,env}){
 try{
  if(env.WEBSITE_CREDIT_RECEIPTS_ENABLED!=="true")throw new ApiError(404,"Receipt unavailable.");
  // Do not call memberSession: it can accept Telegram init and create member/wallet rows.
  const member=await getWebsiteMember(request,env);
  if(!member)throw new ApiError(401,"Sign in on the standalone website.");
  const query=new URL(request.url).searchParams;
  const recovery=createWebCreditRecovery(env),actor={channel:"website",memberId:member.id};
  const result=query.get("history")==="1"?await recovery.history(actor):await recovery.status(actor,query.get("id"));
  return Response.json(result,{headers});
 }catch(error){
  const response=responseError(error);
  for(const [key,value] of Object.entries(headers))response.headers.set(key,value);
  return response;
 }
}
