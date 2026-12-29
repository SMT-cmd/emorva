import {saveEmailPreference} from "../_lib/signup-progress.js";
import {agentSignupProvenanceEnabled} from "../_lib/agent-onboarding.js";
import {ApiError,bodyJson,responseError} from "../_lib/auth.js";
import {dropWebSession,getWebMember,sameOrigin,webCookie} from "../_lib/telegram-web-session.js";
import {renewFounderCookie,dropEmailSession,dropSubjectSessions,emailAccessPolicy,emailCookie,emailEnabled,emailMember,emailSession,provider} from "../_lib/email-signin.js";

const reply=(body,...cookies)=>{
 const headers=new Headers({"cache-control":"no-store"});
 for(const cookie of cookies)headers.append("set-cookie",cookie);
 return Response.json(body,{headers});
};
const emailOf=value=>{
 const email=typeof value==="string"?value.trim().toLowerCase():"";
 if(email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw new ApiError(400,"Enter a valid email address.");
 return email;
};
const passwordOf=(value,min)=>{
 if(typeof value!=="string"||value.length<min||new TextEncoder().encode(value).length>72)throw new ApiError(400,min>1?"Choose a password of at least 12 characters (up to 72 bytes).":"Enter your password.");
 return value;
};
function checkEmailDelivery(response){
 if(response.ok)return;
 const reason=response.out?.error_code;
 // Keep responses uniform for addresses that may already have an account.
 if(["user_already_exists","email_exists","user_not_found"].includes(reason))return;
 if(reason==="weak_password")throw new ApiError(400,"Choose a stronger password and try again.");
 throw new ApiError(503,"Emorva couldn’t request an email code. Please try again later.");
}
export async function onRequestGet({env,request}){
 try{
  const enabled=emailEnabled(env),access=emailAccessPolicy(env);
  const [email,telegram]=await Promise.all([emailMember(request,env),getWebMember(request,env)]);
  return reply({enabled,signedIn:!!email,telegramSignedIn:!!telegram,signupEnabled:enabled&&(access.publicSignup||!!access.pilot?.size),...(agentSignupProvenanceEnabled(env)?{agentSignupProvenance:true}:{})});
 }
 catch(error){return responseError(error);}
}
export function postWith(fetcher){
 return async ({env,request})=>{
  try{
   const enabled=emailEnabled(env);
   if(!enabled&&!env.DB)throw new ApiError(404,"Email sign-in is not open yet.");
   sameOrigin(request);
   const body=await bodyJson(request,6000);
   if(body.action==="logout"){
    await Promise.all([dropEmailSession(env,request),dropWebSession(request,env)]);
    return reply({signedIn:false},emailCookie("",0),webCookie("",0));
   }
   if(!enabled)throw new ApiError(404,"Email sign-in is not open yet.");
   if(await getWebMember(request,env)||await emailMember(request,env))throw new ApiError(409,"Sign out of Emorva on this browser before signing in again.");
   const email=emailOf(body.email);
   const access=emailAccessPolicy(env),invited=access.pilot?.has(email)===true;
   const enroll=access.publicSignup||invited;
   if((access.pilot&&!invited)||(body.action==="signup"&&!enroll)){
    if(body.action==="signup"||body.action==="recover")return reply({checkEmail:true});
    throw new ApiError(401,"Sign-in could not be verified.");
   }
   const call=(path,data,access)=>provider(env,path,data,{access,fetcher});
   const proof=typeof body.captchaToken==="string"&&body.captchaToken.length<=3500?body.captchaToken:undefined;
   const meta=proof?{gotrue_meta_security:{captcha_token:proof}}:{};
   if(body.action==="signup"){
    const response=await call("signup",{email,password:passwordOf(body.password,12),...meta});
    if(response.out?.access_token)throw new ApiError(503,"Email confirmation needs configuration.");
    checkEmailDelivery(response);
    return reply({checkEmail:true});
   }
   if(body.action==="recover"){
    checkEmailDelivery(await call("recover",{email,...meta}));
    return reply({checkEmail:true});
   }
   if(body.action==="login"){
    const response=await call("token?grant_type=password",{email,password:passwordOf(body.password,1),...meta});
    if(!response.ok)throw new ApiError(401,"Check your email and password, and confirm your email before signing in.");
    return await finishSession(env,body,response.out.user,{enroll,onboardingCode:body.publicAgentSlug!==undefined?undefined:body.onboardingCode,namedRecruiterSlug:body.namedRecruiterSlug,invite:body.publicAgentSlug!==undefined?undefined:body.invite});
   }
   if(body.action==="confirm"||body.action==="reset"){
    if(typeof body.code!=="string"||!/^\d{6}$/.test(body.code))throw new ApiError(400,"Enter the six-digit code from your email.");
    const recovery=body.action==="reset";
    const password=recovery?passwordOf(body.password,12):null;
    const response=await call("verify",{email,token:body.code,type:recovery?"recovery":"signup",...meta});
    if(!response.ok||typeof response.out?.access_token!=="string"||typeof response.out?.user?.id!=="string")throw new ApiError(401,"This email code is invalid or expired.");
    if(!recovery)return await finishSession(env,body,response.out.user,{enroll,onboardingCode:body.onboardingCode,namedRecruiterSlug:body.namedRecruiterSlug,invite:body.invite,recruitmentConsent:body.recruitmentConsent===true,publicAgentSlug:body.publicAgentSlug,publicAgentConsent:body.publicAgentConsent===true});
    await dropSubjectSessions(env,response.out.user.id);
    const result=await call("user",{password},response.out.access_token);
    if(!result.ok)throw new ApiError(400,"Password reset could not finish. Request a new code and try again.");
    await dropSubjectSessions(env,response.out.user.id);
    return reply({passwordUpdated:true},emailCookie("",0));
   }
   throw new ApiError(400,"Choose a sign-in action.");
  }catch(error){return responseError(error);}
 };
}
export const onRequestPost=postWith();

async function finishSession(env,body,user,options){
 const token=await emailSession(env,user,options);
 try{await saveEmailPreference(env,user,body.updates,body.journey)}catch{console.warn("journey_preference_unavailable")}
 const extended=user.id===env.FOUNDER_SUPABASE_SUBJECT?await renewFounderCookie(env,token):null;
 return reply({signedIn:true},extended||emailCookie(token));
}
