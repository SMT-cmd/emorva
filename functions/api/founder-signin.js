import {ApiError,responseError,bodyJson} from "../_lib/auth.js";
import {founderConfig,issueFounderChallenge,finishFounderSignin,getFounder,endFounderSignin,cookieValue,guardedCookie,challengeCookie,sessionCookie} from "../_lib/founder-signin.js";
import {dropWebSession,webCookie} from "../_lib/telegram-web-session.js";
import {renewFounderRequest,dropEmailSession,emailCookie} from "../_lib/email-signin.js";
import {founderAccess,founderProvider} from "../_lib/founder-access.js";
const reply=(body,cookies=[])=>{
 const headers=new Headers({"cache-control":"no-store"});
 for(const c of cookies)headers.append("set-cookie",c);
 return Response.json(body,{headers});
};
function requireSameOrigin(request){
 if(request.headers.get("origin")!==new URL(request.url).origin)throw new ApiError(403,"Use the founder workspace to sign in.");
}
export async function onRequestGet({request,env}){
 try{
  const provider=founderProvider(env);
  if(provider!=="google"){
   const signedIn=!!(await founderAccess(request,env));
   const cookie=signedIn&&provider==="supabase"&&request.method==="GET"?await renewFounderRequest(request,env):null;
   return reply({signedIn,provider},cookie?[cookie]:[]);
  }
  const config=founderConfig(env);
  return reply({signedIn:!!(await getFounder(request,env)),...config});
 }catch(e){return responseError(e);}
}
export async function onRequestPost({request,env}){
 try{
  const provider=founderProvider(env);
  if(provider==="google")founderConfig(env);
  requireSameOrigin(request);
  const data=await bodyJson(request,12000);
  if(provider==="supabase"){
   if(data.action!=="logout")throw new ApiError(400,"Use email sign-in to open the founder workspace.");
   await Promise.all([dropEmailSession(env,request),dropWebSession(request,env)]);
   return reply({signedIn:false},[emailCookie("",0),webCookie("",0)]);
  }
  if(provider==="telegram"){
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
