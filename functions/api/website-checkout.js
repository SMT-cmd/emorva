import {ApiError,bodyJson,responseError} from "../_lib/auth.js";
import {emailMember} from "../_lib/email-signin.js";
import {getWebMember,sameOrigin} from "../_lib/telegram-web-session.js";
import {createWebsitePaidFlow} from "../_lib/website-paid-flow.js";

const headers={"cache-control":"private, no-store","vary":"Cookie","referrer-policy":"no-referrer"};
const validId=value=>typeof value==="string"&&/^[A-Za-z0-9_:-]{1,80}$/.test(value);
export async function onRequestPost({request,env}){
 try{
  if(env.WEBSITE_CHECKOUT_ENABLED!=="true"||env.WEBSITE_CREDIT_RECEIPTS_ENABLED!=="true"||env.MEMBER_BLOCKING_GUARDS_REQUIRED!=="true")throw new ApiError(404,"Website checkout is unavailable.");
  if(request.headers.has("authorization"))throw new ApiError(401,"Sign in on the standalone website.");
  sameOrigin(request);
  const member=await getWebMember(request,env)||await emailMember(request,env);
  if(!member)throw new ApiError(401,"Sign in on the standalone website.");
  const {action,connectionId,quoteId,confirmed}=await bodyJson(request,600);
  if(!validId(connectionId))throw new ApiError(400,"Choose a connection.");
  const principal={channel:"website",memberId:member.id};
  const flow=createWebsitePaidFlow(env);
  if(action==="quote")return Response.json(await flow.quote(principal,connectionId),{headers});
  if(action==="settle"){
   if(confirmed!==true||!validId(quoteId))throw new ApiError(400,"Confirm the quoted fee before spending credits.");
   return Response.json(await flow.settle(principal,{connectionId,quoteId}),{headers});
  }
  throw new ApiError(400,"Choose a checkout action.");
 }catch(error){
  const response=responseError(error);
  for(const [name,value] of Object.entries(headers))response.headers.set(name,value);
  return response;
 }
}
