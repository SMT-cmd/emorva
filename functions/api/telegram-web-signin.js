import {ApiError,authenticate,bodyJson,responseError} from "../_lib/auth.js";
import {dropEmailSession,emailCookie,emailMember} from "../_lib/email-signin.js";
import {dropWebSession,getTelegramFounder,getWebMember,issueHandoff,redeemHandoff,sameOrigin,webCookie,webSigninEnabled} from "../_lib/telegram-web-session.js";

function reply(data,...cookies){
 const headers=new Headers({"cache-control":"no-store","referrer-policy":"no-referrer"});
 for(const cookie of cookies)headers.append("set-cookie",cookie);
 return Response.json(data,{headers});
}
export async function onRequestGet({request,env}){
 try{
  const enabled=webSigninEnabled(env),member=await getWebMember(request,env);
  return reply({enabled,signedIn:!!member});
 }catch(e){return responseError(e);}
}
export async function onRequestPost({request,env}){
 try{
  const enabled=webSigninEnabled(env);
  if(!enabled&&!env.DB)throw new ApiError(404,"Telegram website sign-in is not active.");
  sameOrigin(request);
  const input=await bodyJson(request);
  if(input.action==="logout"){
   await Promise.all([dropWebSession(request,env),dropEmailSession(env,request)]);
   return reply({signedIn:false},webCookie("",0),emailCookie("",0));
  }
  if(!enabled)throw new ApiError(404,"Telegram website sign-in is not active.");
  if(input.action==="issue"){
   const identity=await authenticate(request,env,300);
   return reply(await issueHandoff(env,identity.telegramId,{onboardingCode:input.onboardingCode}));
  }
  if(input.action==="redeem"){
   if(await getWebMember(request,env)||await emailMember(request,env))throw new ApiError(409,"Sign out of Emorva on this browser before opening a new sign-in link.");
   const token=await redeemHandoff(env,input.code,input.pin);
   const sessionRequest=new Request(request.url,{headers:{cookie:webCookie(token).split(";")[0]}});
   const founder=await getTelegramFounder(sessionRequest,env);
   return reply({signedIn:true,workspace:founder?"founder":"member"},webCookie(token));
  }
  throw new ApiError(400,"Choose a sign-in action.");
 }catch(e){return responseError(e);}
}
