import {createRemoteJWKSet,jwtVerify} from "jose";
import {ApiError} from "./auth.js";
import {founderPairingRequired} from "./telegram-founder-pairing.js";
import {pilotAccessRestricted} from "./telegram-web-session.js";
const googleKeys=createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));
const tokenRE=/^[A-Za-z0-9_-]{43}$/;
export const challengeCookie="__Host-emorva-founder-proof";
export const sessionCookie="__Host-emorva-founder";
const now=()=>Math.floor(Date.now()/1000);
export function makeSecret(){
 const b=crypto.getRandomValues(new Uint8Array(32));
 return btoa(String.fromCharCode(...b)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
}
async function digest(v){return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(v))),n=>n.toString(16).padStart(2,"0")).join("")}
export function cookieValue(request,name){
 const vals=(request.headers.get("cookie")||"").split(";").map(s=>s.trim()).filter(s=>s.startsWith(name+"="));
 if(vals.length!==1)return null;
 const v=vals[0].slice(name.length+1);return tokenRE.test(v)?v:null;
}
export function guardedCookie(name,value,age){
 return name+"="+value+"; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age="+age;
}
export function exactFounderEmail(claims,emails,nonce){
 if(typeof claims?.email!=="string"||claims.email_verified!==true||typeof claims?.sub!=="string"||!claims.sub||claims.nonce!==nonce)return false;
 const normalized=claims.email.trim().toLowerCase();
 return normalized.endsWith("@gmail.com")&&emails.includes(normalized);
}
function configured(env){
 if(env.FOUNDER_SIGNIN_ENABLED!=="true"||env.FOUNDER_TELEGRAM_SIGNIN_ENABLED==="true"||founderPairingRequired(env)||pilotAccessRestricted(env)||
  !env.DB||!env.FOUNDER_MEMBER_ID||!env.FOUNDER_GOOGLE_CLIENT_ID||!/^[a-z0-9.-]+\.apps\.googleusercontent\.com$/i.test(env.FOUNDER_GOOGLE_CLIENT_ID)){
  throw new ApiError(404,"Founder sign-in is not active.");
 }
 let emails,subjects;
 try{emails=JSON.parse(env.FOUNDER_LOGIN_EMAILS);subjects=JSON.parse(env.FOUNDER_GOOGLE_SUBJECTS);}
 catch{throw new ApiError(503,"Founder sign-in needs configuration.");}
 if(!Array.isArray(emails)||!emails.length||emails.length>4||emails.some(e=>typeof e!=="string"||!/^[a-z0-9.+_-]+@gmail\.com$/i.test(e))||
  !Array.isArray(subjects)||subjects.length!==emails.length||new Set(subjects).size!==subjects.length||
  subjects.some(subject=>typeof subject!=="string"||!/^[!-~]{1,255}$/.test(subject))){
  throw new ApiError(503,"Founder sign-in needs configuration.");
 }
 return {emails:emails.map(e=>e.toLowerCase()),subjects};
}
export function founderConfig(env){configured(env);return {clientId:env.FOUNDER_GOOGLE_CLIENT_ID};}
export async function issueFounderChallenge(env){
 configured(env);const t=now(), nonce=makeSecret();
 await env.DB.batch([
  env.DB.prepare("DELETE FROM staged_founder_login_challenges WHERE expires_at<=?").bind(t),
  env.DB.prepare("INSERT INTO staged_founder_login_challenges(nonce_hash,expires_at) VALUES(?,?)").bind(await digest(nonce),t+300)
 ]);
 return nonce;
}
export async function verifyGoogleFounderClaims(credential,audience){
 const {payload}=await jwtVerify(credential,googleKeys,{issuer:["https://accounts.google.com","accounts.google.com"],audience,algorithms:["RS256"],requiredClaims:["exp","iat","sub","nonce","email","email_verified"],maxTokenAge:"10m"});
 if(payload.azp&&payload.azp!==audience)throw new Error("Invalid authorized party");
 return payload;
}
export async function finishFounderSignin(env,{credential,nonce},verify=verifyGoogleFounderClaims){
 const {emails,subjects}=configured(env);
 if(!nonce||!tokenRE.test(nonce)||typeof credential!=="string"||credential.length>10000||!credential)throw new ApiError(401,"Sign-in could not be verified.");
 let claims;
 try{claims=await verify(credential,env.FOUNDER_GOOGLE_CLIENT_ID);}catch{throw new ApiError(401,"Sign-in could not be verified.");}
 const subjectIndex=subjects.indexOf(claims?.sub);
 if(subjectIndex===-1||!exactFounderEmail(claims,[emails[subjectIndex]],nonce))throw new ApiError(403,"This account does not have founder access.");
 const proof=await digest(nonce), token=makeSecret(), session=await digest(token),t=now();
 const r=await env.DB.batch([
  env.DB.prepare("DELETE FROM staged_founder_signins WHERE expires_at<=?").bind(t),
  env.DB.prepare("INSERT INTO staged_founder_signins(session_hash,member_id,identity_subject,expires_at) SELECT ?,f.member_id,?,? FROM staged_founder_roles f JOIN members m ON m.id=f.member_id WHERE f.member_id=? AND m.status='active' AND EXISTS(SELECT 1 FROM staged_founder_login_challenges WHERE nonce_hash=? AND expires_at>?)").bind(session,claims.sub,t+14400,env.FOUNDER_MEMBER_ID,proof,t),
  env.DB.prepare("DELETE FROM staged_founder_login_challenges WHERE nonce_hash=?").bind(proof)
 ]);
 if(Number(r[1]?.meta?.changes)!==1)throw new ApiError(409,"Sign-in expired or the founder account is not active.");
 return token;
}
export async function getFounder(request,env){
 const {subjects}=configured(env),token=cookieValue(request,sessionCookie);
 if(!token)return null;
 return env.DB.prepare(`SELECT f.member_id AS memberId FROM staged_founder_signins s
  JOIN staged_founder_roles f ON f.member_id=s.member_id JOIN members m ON m.id=f.member_id
  WHERE s.session_hash=? AND f.member_id=? AND m.status='active' AND s.expires_at>?
   AND s.identity_subject IN (SELECT value FROM json_each(?))`)
  .bind(await digest(token),env.FOUNDER_MEMBER_ID,now(),JSON.stringify(subjects)).first();
}
export async function endFounderSignin(request,env){
 configured(env);const token=cookieValue(request,sessionCookie);
 if(token)await env.DB.prepare("DELETE FROM staged_founder_signins WHERE session_hash=?").bind(await digest(token)).run();
}
