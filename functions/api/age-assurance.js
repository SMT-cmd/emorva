import {ageFlowEnabled} from "../_lib/age-environment.js";
import {ApiError,bodyJson,responseError} from "../_lib/auth.js";
import {sameOrigin} from "../_lib/telegram-web-session.js";
import {getWebsiteMember} from "../_lib/website-member.js";

const reply=(payload,status=200)=>Response.json(payload,{status,headers:{"cache-control":"private, no-store","referrer-policy":"no-referrer"}});
const attemptFor=(db,memberId)=>db.prepare("SELECT attempt_id,expires_at,decision FROM member_age_assurance_attempts WHERE member_id=?").bind(memberId).first();
const now=()=>Math.floor(Date.now()/1000);

async function browserMember(request,env){
 if(request.headers.has("authorization")||!env.DB)throw new ApiError(401,"Sign in on the Emorva website.");
 const member=await getWebsiteMember(request,env);
 if(!member)throw new ApiError(401,"Sign in on the Emorva website.");
 return member;
}

function providerOrigin(env){
 try{
  const url=new URL(env.AGE_ASSURANCE_PROVIDER_ORIGIN);
  if(url.protocol==="https:"&&url.href===url.origin+"/")return url.origin;
 }catch{}
 throw new ApiError(503,"Age verification is temporarily unavailable.");
}

// When the provider has a fixed browser return address, don't create checks on
// another host's cookie scope. Existing signed-in member status checks still work.
function canonicalStartUrl(request,env){
 const value=env.AGE_ASSURANCE_CANONICAL_ORIGIN;
 if(value===undefined)return null;
 try{
  const url=new URL(value);
  if(url.protocol==="https:"&&url.href===url.origin+"/"){
   return url.origin===new URL(request.url).origin?null:new URL("/app?view=profile#age-verification",url).href;
  }
 }catch{}
 throw new ApiError(503,"Age verification is temporarily unavailable.");
}

async function adapter(env,action,attempt){
 const response=await env.AGE_ASSURANCE_PROVIDER.fetch(new Request("https://age-assurance.internal/"+action,{
  method:"POST",headers:{"content-type":"application/json"},
  body:JSON.stringify({attemptId:attempt.attempt_id,expiresAt:attempt.expires_at,minimumAge:18}),
  signal:AbortSignal.timeout(8000),
 }));
 if(response.status===429)throw new ApiError(429,"Age verification has reached capacity. Try again later.");
 if(!response.ok)throw new ApiError(503,"Age verification is temporarily unavailable.");
 const value=await response.json();
 if(value?.attemptId!==attempt.attempt_id)throw new ApiError(503,"Age verification could not be confirmed.");
 return value;
}

export async function onRequestGet({request,env}){
 try{
  if(!ageFlowEnabled(env))return reply({enabled:false});
  if(typeof env.AGE_ASSURANCE_PROVIDER?.fetch!=="function"){
   await browserMember(request,env);
   return reply({enabled:true,mode:"declaration"});
  }
  providerOrigin(env);
  const member=await browserMember(request,env);
  const attempt=await attemptFor(env.DB,member.id);
  const startUrl=canonicalStartUrl(request,env);
  return reply({enabled:true,...(startUrl?{canonicalStartUrl:startUrl}:{}),state:member.adult_assurance_status==="passed"?"passed":
   attempt?.decision==="pending"?(attempt.expires_at>now()?"pending":"expired"):member.adult_assurance_status});
 }catch(error){return responseError(error);}
}

export async function onRequestPost({request,env}){
 try{
  if(!ageFlowEnabled(env))throw new ApiError(404,"Age verification unavailable.");
  if(typeof env.AGE_ASSURANCE_PROVIDER?.fetch!=="function")throw new ApiError(503,"Independent age verification is unavailable. You can still record your age declaration.");
  sameOrigin(request);
  const origin=providerOrigin(env);
  const member=await browserMember(request,env);
  const {action}=await bodyJson(request);
  if(action!=="begin"&&action!=="check")throw new ApiError(400,"Choose an age verification action.");
  if(member.adult_assurance_status==="passed")return reply({state:"passed"});
  if(action==="begin"){
   const startUrl=canonicalStartUrl(request,env);
   if(startUrl)return reply({error:"Open Emorva’s main website to start age verification.",canonicalStartUrl:startUrl},409);
   const at=now();
   await env.DB.prepare(`INSERT INTO member_age_assurance_attempts(member_id,attempt_id,expires_at)
    SELECT id,?,? FROM members WHERE id=? AND status IN ('pending','active') AND adult_assurance_status<>'passed'
    ON CONFLICT(member_id) DO UPDATE SET attempt_id=excluded.attempt_id,expires_at=excluded.expires_at,decision='pending',decided_at=NULL
    WHERE member_age_assurance_attempts.expires_at<=?`).bind(crypto.randomUUID(),at+1200,member.id,at).run();
   const attempt=await attemptFor(env.DB,member.id);
   if(!attempt||attempt.decision!=="pending")throw new ApiError(409,"Wait for the current attempt to close before trying again.");
   const value=await adapter(env,"begin",attempt);
   const link=new URL(value.url);
   if(link.origin!==origin||link.username||link.password||link.href.length>2000)throw new ApiError(503,"The verification link is unavailable.");
   return reply({state:"pending",url:link.href});
  }
  const attempt=await attemptFor(env.DB,member.id);
  if(!attempt||attempt.expires_at<=now())return reply({state:"expired"});
  if(attempt.decision!=="pending")return reply({state:attempt.decision});
  const value=await adapter(env,"check",attempt);
  if(value.decision==="pending")return reply({state:"pending"});
  const proof=value.decision==="passed"&&value.ageAtLeast18===true;
  if(!proof&&value.decision!=="failed")throw new ApiError(503,"Age verification could not be confirmed.");
  const decision=proof?"passed":"failed",at=now();
  const [resolved]=await env.DB.batch([
   env.DB.prepare(`UPDATE member_age_assurance_attempts SET decision=?,decided_at=?
    WHERE member_id=? AND attempt_id=? AND expires_at>? AND decision='pending'
    AND EXISTS (SELECT 1 FROM members WHERE id=? AND status IN ('pending','active') AND adult_assurance_status<>'passed')`)
    .bind(decision,at,member.id,attempt.attempt_id,at,member.id),
   env.DB.prepare(`UPDATE members SET adult_assurance_status=?,status=CASE WHEN ?='passed' THEN 'active' ELSE status END,
    age_assured_at=CASE WHEN ?='passed' THEN datetime('now') ELSE age_assured_at END,updated_at=datetime('now')
    WHERE id=? AND status IN ('pending','active') AND adult_assurance_status<>'passed'
    AND EXISTS (SELECT 1 FROM member_age_assurance_attempts WHERE member_id=? AND attempt_id=? AND decision=? AND decided_at=? AND expires_at>?)`)
    .bind(decision,decision,decision,member.id,member.id,attempt.attempt_id,decision,at,at),
  ]);
  if(resolved.meta?.changes===1)return reply({state:decision});
  const current=await attemptFor(env.DB,member.id);
  return reply({state:current?.attempt_id===attempt.attempt_id&&current.expires_at>at?current.decision:"expired"});
 }catch(error){return responseError(error);}
}
