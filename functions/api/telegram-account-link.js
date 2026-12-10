import {ApiError,authenticate,bodyJson,responseError} from "../_lib/auth.js";
import {emailEnabled,emailMember} from "../_lib/email-signin.js";
import {expectedFounderId} from "../_lib/telegram-founder-pairing.js";
import {hashTelegramLinkToken,makeTelegramLinkToken,telegramLinkSql} from "../_lib/telegram-account-link.js";
import {sameOrigin,webSigninEnabled} from "../_lib/telegram-web-session.js";

const reply=body=>Response.json(body,{headers:{"cache-control":"no-store","referrer-policy":"no-referrer"}});
const miniAppUrl=env=>{
 const url=env.TELEGRAM_ACCOUNT_LINK_MINI_APP_URL;
 return env.TELEGRAM_ACCOUNT_LINK_ENABLED==="true"&&emailEnabled(env)&&webSigninEnabled(env)
  &&typeof url==="string"&&/^https:\/\/t\.me\/EmorvaBot(?:\/[A-Za-z][A-Za-z0-9_]{2,31})?$/i.test(url)?url:null;
};
const denied=()=>new ApiError(409,"This request can no longer be linked. Open a fresh request or contact support for an existing account.");
const requireEmail=async(request,env)=>{
 if(request.headers.has("authorization"))throw new ApiError(401,"Sign in on the website to manage linking.");
 const member=await emailMember(request,env);
 if(!member)throw new ApiError(401,"Sign in on the website to manage linking.");
 return member;
};

export async function onRequestGet({request,env}){
 try{
  if(!miniAppUrl(env))return reply({enabled:false});
  const member=await requireEmail(request,env);
  if(member.telegram_user_id)return reply({enabled:true,linked:true});
  const pending=await env.DB.prepare(`SELECT id,claimed_telegram_id AS telegramAccount,expires_at AS expiresAt
   FROM staged_telegram_account_links WHERE web_member_id=? AND approved_at IS NULL
    AND expires_at>unixepoch() ORDER BY expires_at DESC LIMIT 1`).bind(member.id).first();
  return reply({enabled:true,linked:false,pending});
 }catch(error){return responseError(error);}
}

export async function onRequestPost({request,env}){
 try{
  const url=miniAppUrl(env);
  if(!url)throw new ApiError(404,"Telegram linking is not open.");
  sameOrigin(request);
  const input=await bodyJson(request,1000);
  if(input.action==="claim"){
   const {telegramId}=await authenticate(request,env,300);
   const init=new URLSearchParams(request.headers.get("authorization").slice(4));
   const hash=await hashTelegramLinkToken(init.get("start_param"));
   if(!hash||telegramId===expectedFounderId(env))throw denied();
   const result=await env.DB.prepare(telegramLinkSql.claim).bind(telegramId,hash).run();
   if(result.meta?.changes!==1)throw denied();
   return reply({claimed:true,telegramAccount:telegramId});
  }
  const member=await requireEmail(request,env);
  if(member.telegram_user_id)throw denied();
  if(input.action==="issue"){
   const token=makeTelegramLinkToken();
   const id=crypto.randomUUID();
   const result=await env.DB.batch([
    env.DB.prepare("DELETE FROM staged_telegram_account_links WHERE web_member_id=? AND approved_at IS NULL").bind(member.id),
    env.DB.prepare(telegramLinkSql.issue).bind(id,await hashTelegramLinkToken(token),member.id)
   ]);
   if(result[1]?.meta?.changes!==1)throw denied();
   const destination=new URL(url);
   destination.searchParams.set("startapp",token);
   return reply({url:destination.href});
  }
  if(input.action==="confirm"){
   const {id,telegramAccount}=input;
   if(typeof id!=="string"||!/^[-0-9a-f]{36}$/.test(id)||
    typeof telegramAccount!=="string"||!/^\d{1,16}$/.test(telegramAccount)||telegramAccount===expectedFounderId(env))throw denied();
   try{
    const result=await env.DB.prepare(telegramLinkSql.confirm).bind(id,member.id,telegramAccount).run();
    if(result.meta?.changes!==1)throw denied();
   }catch(error){
    if(/account cannot be linked automatically|link expired or unavailable/.test(error.message))throw denied();
    throw error;
   }
   return reply({linked:true});
  }
  throw new ApiError(400,"Choose a linking action.");
 }catch(error){return responseError(error);}
}
