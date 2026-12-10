import {ApiError,responseError} from "../_lib/auth.js";
import {emailMember} from "../_lib/email-signin.js";
import {getWebMember} from "../_lib/telegram-web-session.js";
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
  // Website sessions use the same cookie resolution order as the existing account experience.
  if(request.headers.has("authorization"))throw new ApiError(401,"Sign in on the standalone website.");
  const member=await getWebMember(request,env)||await emailMember(request,env);
  if(!member)throw new ApiError(401,"Sign in on the standalone website.");
  const connectionId=new URL(request.url).searchParams.get("id");
  const result=await createWebCreditRecovery(env).status({channel:"website",memberId:member.id},connectionId);
  return Response.json(result,{headers});
 }catch(error){
  const response=responseError(error);
  for(const [key,value] of Object.entries(headers))response.headers.set(key,value);
  return response;
 }
}
