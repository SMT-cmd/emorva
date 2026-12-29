import {newNamedMemberAgentBinding,newMemberAgentBinding,newMemberAgentProvenance,newBrandedMemberAgentBinding,newBrandedMemberAgentProvenance} from "./agent-onboarding.js";
import {ApiError} from "./auth.js";
import {pilotAccessRestricted,sameOrigin} from "./telegram-web-session.js";

const cookie="__Host-emorva-email";
const lifetime=3600;
const providerTimeoutMs=15000;
const subjectOk=x=>typeof x==="string"&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(x);
const lex=x=>Array.from(x,b=>b.toString(16).padStart(2,"0")).join("");
const digest=async x=>lex(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(x))));
const time=()=>Math.floor(Date.now()/1000);
export const emailCookie=(token="",age=lifetime)=>cookie+"="+token+"; Path=/; Max-Age="+age+"; Secure; HttpOnly; SameSite=Strict";
const readToken=request=>{
 const values=(request.headers.get("cookie")||"").split(";").map(s=>s.trim()).filter(s=>s.startsWith(cookie+"="));
 const v=values.length===1?values[0].slice(cookie.length+1):"";
 return /^[0-9a-f]{64}$/.test(v)?v:null;
};
export function emailEnabled(env){
 return env.EMAIL_SIGNIN_ENABLED==="true"&&!pilotAccessRestricted(env)&&!!env.DB&&
  /^https:\/\/[a-z0-9]+\.supabase\.co$/.test(env.EMORVA_AUTH_URL||"")&&
  /^sb_publishable_[-_A-Za-z0-9]+$/.test(env.EMORVA_AUTH_PUBLISHABLE_KEY||"");
}
export function emailAccessPolicy(env){
 if(env.EMAIL_PILOT_EMAILS===undefined)return {pilot:null,publicSignup:env.EMAIL_PUBLIC_SIGNUP_ENABLED==="true"};
 let values;
 try{values=JSON.parse(env.EMAIL_PILOT_EMAILS);}catch{}
 const valid=Array.isArray(values)&&values.length<=50&&values.every(value=>typeof value==="string"&&value.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value));
 return {pilot:new Set(valid?values.map(value=>value.toLowerCase()):[]),publicSignup:false};
}
export async function provider(env,path,data,options={}){
 const {access,fetcher=fetch}=options;
 const headers={"apikey":env.EMORVA_AUTH_PUBLISHABLE_KEY,"content-type":"application/json"};
 if(access)headers.authorization="Bearer "+access;
 const started=Date.now(),operation=path.split("?")[0];
 const signal=AbortSignal.timeout(providerTimeoutMs);
 // Log only transport metadata. Provider bodies, credentials and email addresses stay private.
 const warn=(reason,status)=>console.warn("Emorva Auth upstream failure",{operation,reason,status,elapsedMs:Date.now()-started});
 let r;
 // Older Pages compatibility dates do not support redirect:"error". Manual mode
 // never forwards email, passwords or bearer tokens; reject every 3xx ourselves.
 try{r=await fetcher(env.EMORVA_AUTH_URL+"/auth/v1/"+path,{method:path==="user"?"PUT":"POST",headers,body:JSON.stringify(data),redirect:"manual",signal});}
 catch{
  warn(signal.aborted?"timeout":"connection",null);
  if(signal.aborted)throw new ApiError(503,"Email sign-in is taking longer than expected. If you requested a code, check your email before trying again.");
  throw new ApiError(503,"Couldn’t reach email sign-in. Please try again.");
 }
 if(r.redirected||(r.status>=300&&r.status<400)){warn("provider_redirect",r.status);throw new ApiError(503,"Email sign-in is temporarily unavailable. Please try again shortly.");}
 if(r.status===429)throw new ApiError(429,"Too many attempts. Try again shortly.");
 if(r.status>=500){warn("provider_response",r.status);throw new ApiError(503,"Email sign-in is temporarily unavailable. Please try again shortly.");}
 let out={};try{out=await r.json();}catch{}
 return {ok:r.ok,out};
}
export async function emailSession(env,user,{enroll=false,onboardingCode,namedRecruiterSlug,invite,recruitmentConsent=false,publicAgentSlug,publicAgentConsent=false}={}){
 if(!subjectOk(user?.id)||typeof user.email_confirmed_at!=="string"||!user.email_confirmed_at)throw new ApiError(401,"Confirm your email before signing in.");
 const id="email:"+user.id;
 const t=time(),token=lex(crypto.getRandomValues(new Uint8Array(32))),hash=await digest(token);
 const registration=[];
 if(enroll){
  const branded=publicAgentSlug!==undefined;
  const agent=branded?newBrandedMemberAgentBinding(env,id,publicAgentSlug,publicAgentConsent):namedRecruiterSlug!==undefined?newNamedMemberAgentBinding(env,id,onboardingCode,namedRecruiterSlug):newMemberAgentBinding(env,id,onboardingCode);
  registration.push(env.DB.prepare("INSERT OR IGNORE INTO members(id) SELECT ? WHERE NOT EXISTS(SELECT 1 FROM email_member_identities WHERE provider_subject=?)").bind(id,user.id));
  if(agent){
   registration.push(agent);
   const proof=branded?newBrandedMemberAgentProvenance(env,id,publicAgentSlug):newMemberAgentProvenance(env,id,onboardingCode,recruitmentConsent);
   if(proof)registration.push(proof);
  }
  if(env.MEMBER_INVITES_PREVIEW!=="disabled"&&!branded&&!onboardingCode&&typeof invite==="string"&&/^[a-f0-9]{32}$/.test(invite)){
   registration.push(env.DB.prepare(`INSERT OR IGNORE INTO member_invitations(invited_id,inviter_id)
    SELECT ?,c.member_id FROM member_invite_codes c JOIN members m ON m.id=c.member_id
    WHERE changes()=1 AND c.code=? AND m.status='active' AND c.member_id<>?
    AND NOT EXISTS(SELECT 1 FROM email_member_identities WHERE provider_subject=?)`).bind(id,invite,id,user.id));
  }
  registration.push(env.DB.prepare("INSERT OR IGNORE INTO email_member_identities(provider_subject,member_id) VALUES(?,?)").bind(user.id,id));
 }
 const out=await env.DB.batch([
  ...registration,
  env.DB.prepare("DELETE FROM email_web_sessions WHERE token_hash IN (SELECT token_hash FROM email_web_sessions WHERE expires_at<=? LIMIT 32)").bind(t),
  env.DB.prepare("INSERT INTO email_web_sessions(token_hash,member_id,expires_at) SELECT ?,m.id,? FROM email_member_identities i JOIN members m ON i.member_id=m.id WHERE i.provider_subject=? AND m.status IN ('active','pending')").bind(hash,t+lifetime,user.id)
 ]);
 if(out.at(-1)?.meta?.changes!==1)throw new ApiError(403,"Account unavailable.");
 return token;
}
export async function emailMember(request,env){
 const t=readToken(request);
 if(!t||!emailEnabled(env))return null;
 if(!["GET","HEAD"].includes(request.method))sameOrigin(request);
 return env.DB.prepare("SELECT m.* FROM email_web_sessions s JOIN members m ON m.id=s.member_id WHERE s.token_hash=? AND s.expires_at>? AND m.status IN ('active','pending')").bind(await digest(t),time()).first();
}
export async function dropEmailSession(env,request){
 const token=readToken(request);
 if(token)await env.DB.prepare("DELETE FROM email_web_sessions WHERE token_hash=?").bind(await digest(token)).run();
}
export async function dropSubjectSessions(env,subject){
 if(!subjectOk(subject))throw new ApiError(401,"Recovery code is invalid or expired.");
 await env.DB.prepare("DELETE FROM email_web_sessions WHERE member_id=(SELECT member_id FROM email_member_identities WHERE provider_subject=?)").bind(subject).run();
}

const founderLifetime=30*86400;
// Called only for an existing session. Never resurrect an expired/revoked token.
export async function renewFounderCookie(env,token){
 if(!token||env.FOUNDER_SUPABASE_SIGNIN_ENABLED!=="true"||!subjectOk(env.FOUNDER_SUPABASE_SUBJECT))return null;
 const now=time();
 const r=await env.DB.prepare(`UPDATE email_web_sessions SET expires_at=?
 WHERE token_hash=? AND expires_at>? AND member_id IN (
 SELECT i.member_id FROM email_member_identities i JOIN staged_founder_roles f ON f.member_id=i.member_id
 JOIN members m ON m.id=i.member_id WHERE i.provider_subject=? AND m.status IN ('active','pending'))`)
 .bind(now+founderLifetime,await digest(token),now,env.FOUNDER_SUPABASE_SUBJECT).run();
 return r.meta?.changes===1?emailCookie(token,founderLifetime):null;
}
export const renewFounderRequest=(request,env)=>renewFounderCookie(env,readToken(request));
