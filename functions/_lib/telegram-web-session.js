import {newMemberAgentBinding} from "./agent-onboarding.js";
import {ApiError} from "./auth.js";
import {expectedFounderId,founderPairingRequired} from "./telegram-founder-pairing.js";

const cookieName="__Host-emorva-web";
const lifetime=14400;
const now=()=>Math.floor(Date.now()/1000);
const encode=new TextEncoder();
const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
const fresh=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
const valid=value=>typeof value==="string"&&/^[0-9a-f]{64}$/.test(value);
const digest=async value=>hex(new Uint8Array(await crypto.subtle.digest("SHA-256",encode.encode(value))));
const available="m.status IN ('active','pending') AND m.telegram_user_id IS NOT NULL";
export const webSigninEnabled=env=>env.TELEGRAM_WEB_SIGNIN_ENABLED==="true"&&!!env.DB&&!!env.TELEGRAM_BOT_TOKEN;
export const pilotAccessRestricted=env=>env.TELEGRAM_FOUNDER_PILOT_ONLY==="true"||env.TELEGRAM_STAFF_PILOT_ONLY==="true";
function pilotList(env){
 const owner=expectedFounderId(env);
 const ids=owner?[owner]:[];
 // Founder-only takes precedence if both flags are set.
 if(env.TELEGRAM_FOUNDER_PILOT_ONLY==="true"||env.TELEGRAM_STAFF_PILOT_ONLY!=="true")return ids;
 try{
  const staff=JSON.parse(env.TELEGRAM_STAFF_PILOT_IDS||"[]");
  if(Array.isArray(staff)&&staff.length<=50&&staff.every(id=>typeof id==="string"&&/^[1-9]\d{0,15}$/.test(id)&&Number.isSafeInteger(Number(id))))ids.push(...staff);
 }catch{/* Invalid or missing allowlist never opens member access. */}
 return [...new Set(ids)];
}
export function pilotAllows(env,telegramId){
 return !pilotAccessRestricted(env)||pilotList(env).includes(telegramId);
}
export function requirePilotAccess(env,telegramId){
 if(!pilotAllows(env,telegramId))throw new ApiError(403,"Emorva is not open for public signup yet.");
}
export async function telegramMember(env,telegramId,{onboardingCode}={}){
 requirePilotAccess(env,telegramId);
 const read=()=>env.DB.prepare("SELECT * FROM members WHERE telegram_user_id=?").bind(telegramId).first();
 let member=await read();
 if(!member){
  const ownerPairing=env.FOUNDER_TELEGRAM_PAIRING_ENABLED==="true"&&founderPairingRequired(env)&&expectedFounderId(env)===telegramId;
  if(env.TELEGRAM_PUBLIC_SIGNUP_ENABLED!=="true"&&!pilotAccessRestricted(env)&&!ownerPairing)
   throw new ApiError(403,"Emorva is not open for public signup yet.");
  const id=crypto.randomUUID();
  const insert=env.DB.prepare("INSERT OR IGNORE INTO members(id,telegram_user_id) VALUES (?,?)").bind(id,telegramId);
  const agent=newMemberAgentBinding(env,id,onboardingCode);
  if(agent)await env.DB.batch([insert,agent]);else await insert.run();
  member=await read();
 }
 if(!member||!["pending","active"].includes(member.status))throw new ApiError(403,"Account unavailable.");
 return member;
}
export const webCookie=(token="",age=lifetime)=>cookieName+"="+token+"; Path=/; Max-Age="+age+"; Secure; HttpOnly; SameSite=Strict";
export function sameOrigin(request){
 if(request.headers.get("origin")!==new URL(request.url).origin)throw new ApiError(403,"Open Emorva directly to continue.");
}
function cookie(request){
 const pairs=(request.headers.get("cookie")||"").split(";").map(v=>v.trim()).filter(v=>v.startsWith(cookieName+"="));
 return pairs.length===1?pairs[0].slice(cookieName.length+1):"";
}
export async function issueHandoff(env,telegramId,{onboardingCode}={}){
 await telegramMember(env,telegramId,{onboardingCode});
 const token=fresh(),pin=fresh().slice(0,8),hash=await digest(token+pin),t=now();
 const out=await env.DB.batch([
  env.DB.prepare("DELETE FROM telegram_web_handoffs WHERE token_hash IN (SELECT token_hash FROM telegram_web_handoffs WHERE expires_at<=? LIMIT 32)").bind(t),
  env.DB.prepare("INSERT INTO telegram_web_handoffs(token_hash,member_id,expires_at) SELECT ?,m.id,? FROM members m WHERE m.telegram_user_id=? AND "+available).bind(hash,t+90,telegramId)
 ]);
 if(out[1]?.meta?.changes!==1)throw new ApiError(403,"Account unavailable.");
 return {code:token,pin};
}
export async function redeemHandoff(env,code,pin){
 if(!valid(code)||typeof pin!=="string"||!/^[0-9a-f]{8}$/.test(pin))throw new ApiError(401,"This link is invalid or expired. Open a fresh link in Telegram.");
 const t=now(),token=fresh(),codeHash=await digest(code+pin),sessionHash=await digest(token);
 const out=await env.DB.batch([
  env.DB.prepare("DELETE FROM telegram_web_sessions WHERE token_hash IN (SELECT token_hash FROM telegram_web_sessions WHERE expires_at<=? LIMIT 32)").bind(t),
  env.DB.prepare("INSERT INTO telegram_web_sessions(token_hash,member_id,expires_at) SELECT ?,m.id,? FROM telegram_web_handoffs h JOIN members m ON m.id=h.member_id WHERE h.token_hash=? AND h.expires_at>? AND "+available+" AND (?<>1 OR m.telegram_user_id IN (SELECT value FROM json_each(?)))").bind(sessionHash,t+lifetime,codeHash,t,pilotAccessRestricted(env)?1:0,JSON.stringify(pilotList(env))),
  env.DB.prepare("DELETE FROM telegram_web_handoffs WHERE token_hash=?").bind(codeHash)
 ]);
 if(out[1]?.meta?.changes!==1)throw new ApiError(401,"This link is invalid or expired. Open a fresh link in Telegram.");
 return token;
}
export async function getWebMember(request,env){
 const token=cookie(request);
 if(!webSigninEnabled(env)||!valid(token))return null;
 if(!["GET","HEAD"].includes(request.method))sameOrigin(request);
 const member=await env.DB.prepare("SELECT m.* FROM telegram_web_sessions s JOIN members m ON m.id=s.member_id WHERE s.token_hash=? AND s.expires_at>? AND "+available).bind(await digest(token),now()).first();
 return member&&pilotAllows(env,member.telegram_user_id)?member:null;
}
export async function dropWebSession(request,env){
 const token=cookie(request);
 if(valid(token))await env.DB.prepare("DELETE FROM telegram_web_sessions WHERE token_hash=?").bind(await digest(token)).run();
}

export async function getTelegramFounder(request,env){
 const founderId=expectedFounderId(env);
 if(env.FOUNDER_TELEGRAM_SIGNIN_ENABLED!=="true"||!founderId)return null;
 if(pilotAccessRestricted(env)&&!founderPairingRequired(env))return null;
 const member=await getWebMember(request,env);
 if(!member||member.telegram_user_id!==founderId)return null;
 if(founderPairingRequired(env)){
  // A pending member can hold a paired administrative role. Consumer matching
  // still requires the existing member activation and adult-assurance checks.
  return env.DB.prepare(`SELECT f.member_id AS memberId FROM staged_founder_roles f
   JOIN staged_telegram_founder_pairings p ON p.redeemed_member_id=f.member_id
   WHERE f.member_id=? AND p.telegram_user_id=? AND p.redeemed_at IS NOT NULL AND p.revoked_at IS NULL`)
   .bind(member.id,founderId).first();
 }
 if(member.status!=="active")return null;
 return env.DB.prepare("SELECT member_id AS memberId FROM staged_founder_roles WHERE member_id=?").bind(member.id).first();
}
