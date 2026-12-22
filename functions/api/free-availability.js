import {authenticate,bodyJson,ApiError,responseError} from "../_lib/auth.js";
import {changeFreeAvailability,changeWebFreeAvailability} from "../_lib/free-availability.js";
import {getWebMember,requirePilotAccess,sameOrigin} from "../_lib/telegram-web-session.js";
import {getWebsiteMember} from "../_lib/website-member.js";
import {emailMember} from "../_lib/email-signin.js";
import {introTelegramRequired,requireIntroTelegram} from "../_lib/intro-telegram.js";

async function handle(request,env,action){
 if(env.FREE_AVAILABILITY_ENABLED!=="true")throw new ApiError(404,"Availability isn’t open yet.");
 if(request.method!=="GET")sameOrigin(request);
 let result;
 if(request.headers.has("authorization")){
  const {telegramId}=await authenticate(request,env);
  requirePilotAccess(env,telegramId);
  result=await changeFreeAvailability(env.DB,telegramId,action);
 }else{
  const member=introTelegramRequired(env)?await getWebsiteMember(request,env):await getWebMember(request,env)||await emailMember(request,env);
  if(!member)throw new ApiError(401,"Sign in to manage availability.");
  if(action==="start")requireIntroTelegram(env,member);
  result=await changeWebFreeAvailability(env.DB,member.id,action);
 }
 if(result.eligible===false)throw new ApiError(403,"Verify your age and turn on profile visibility before setting availability.");
 return Response.json(result,{headers:{"cache-control":"private, no-store","vary":"Cookie"}});
}
export async function onRequestGet({request,env}){
 try{return await handle(request,env,"status")}catch(e){return responseError(e)}
}
export async function onRequestPost({request,env}){
 try{
  const {action}=await bodyJson(request);
  if(action!=="start"&&action!=="pause")throw new ApiError(400,"Choose start or pause.");
  return await handle(request,env,action);
 }catch(e){return responseError(e)}
}
