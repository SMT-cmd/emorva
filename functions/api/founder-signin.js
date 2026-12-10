import {ApiError,responseError,bodyJson} from "../_lib/auth.js";
import {founderConfig,issueFounderChallenge,finishFounderSignin,getFounder,endFounderSignin,cookieValue,guardedCookie,challengeCookie,sessionCookie} from "../_lib/founder-signin.js";
import {dropWebSession,getTelegramFounder,webCookie} from "../_lib/telegram-web-session.js";
const reply=(body,cookies=[])=>{
 const headers=new Headers({"cache-control":"no-store"});
 for(const c of cookies)headers.append("set-cookie",c);
 return Response.json(body,{headers});
};
function requireSameOrigin(request){
 if(request.headers.get("origin")!==new URL(request.url).origin)throw new ApiError(403,"Use the founder workspace to sign in.");
}
export async function onRequestGet({request,env}){
 try{if(env.FOUNDER_TELEGRAM_SIGNIN_ENABLED==="true")return reply({signedIn:!!(await getTelegramFounder(request,env)),provider:"telegram"});const config=founderConfig(env);const member=await getFounder(request,env);return reply({signedIn:!!member,...config});}catch(e){return responseError(e);}
}
export async function onRequestPost({request,env}){
 try{
  const telegram=env.FOUNDER_TELEGRAM_SIGNIN_ENABLED==="true";
  if(!telegram)founderConfig(env);
  requireSameOrigin(request);
  const data=await bodyJson(request,12000);
  if(telegram){
   if(data.action!=="logout")throw new ApiError(400,"Use the Emorva Mini App to sign in.");
   await dropWebSession(request,env);
   return reply({signedIn:false},[webCookie("",0)]);
  }
  if(data.action==="start"){
   const nonce=await issueFounderChallenge(env);
   return reply({nonce},[guardedCookie(challengeCookie,nonce,300)]);
  }
  if(data.action==="finish"){
   const token=await finishFounderSignin(env,{credential:data.credential,nonce:cookieValue(request,challengeCookie)});
   return reply({signedIn:true},[guardedCookie(sessionCookie,token,14400),guardedCookie(challengeCookie,"",0)]);
  }
  if(data.action==="logout"){
   await endFounderSignin(request,env);
   return reply({signedIn:false},[guardedCookie(sessionCookie,"",0)]);
  }
  throw new ApiError(400,"Choose a sign-in action.");
 }catch(e){return responseError(e);}
}
