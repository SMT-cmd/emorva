import {ApiError,authenticate,bodyJson,responseError} from "../_lib/auth.js";
import {dropWebSession,getTelegramFounder,getWebMember,issueHandoff,redeemHandoff,sameOrigin,webCookie,webSigninEnabled} from "../_lib/telegram-web-session.js";

function reply(data,cookie){
 const headers={"cache-control":"no-store","referrer-policy":"no-referrer"};
 if(cookie)headers["set-cookie"]=cookie;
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
  if(!webSigninEnabled(env))throw new ApiError(404,"Telegram website sign-in is not active.");
  sameOrigin(request);
  const input=await bodyJson(request);
  if(input.action==="issue"){
   const identity=await authenticate(request,env,300);
   return reply(await issueHandoff(env,identity.telegramId));
  }
  if(input.action==="redeem"){
   const token=await redeemHandoff(env,input.code,input.pin);
   const sessionRequest=new Request(request.url,{headers:{cookie:webCookie(token).split(";")[0]}});
   const founder=await getTelegramFounder(sessionRequest,env);
   return reply({signedIn:true,workspace:founder?"founder":"member"},webCookie(token));
  }
  if(input.action==="logout"){
   await dropWebSession(request,env);
   return reply({signedIn:false},webCookie("",0));
  }
  throw new ApiError(400,"Choose a sign-in action.");
 }catch(e){return responseError(e);}
}
