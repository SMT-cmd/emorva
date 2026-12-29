import {dispatch} from "../_lib/age-alerts.js";
import {ApiError,authenticate,bodyJson,responseError} from "../_lib/auth.js";
import {emailEnabled,emailMember} from "../_lib/email-signin.js";
import {expectedFounderId} from "../_lib/telegram-founder-pairing.js";
import {botLinkDestination,hashTelegramLinkToken,makeTelegramLinkToken,telegramLinkSql,telegramBotLinkSql} from "../_lib/telegram-account-link.js";
import {sameOrigin,webSigninEnabled} from "../_lib/telegram-web-session.js";
import {getWebsiteMember} from "../_lib/website-member.js";

const reply=body=>Response.json(body,{headers:{"cache-control":"no-store","referrer-policy":"no-referrer"}});
export function telegramLinkTransport(env){
 if(env.TELEGRAM_ACCOUNT_LINK_ENABLED!=="true"||!emailEnabled(env)||!webSigninEnabled(env))return null;
 const url=env.TELEGRAM_ACCOUNT_LINK_MINI_APP_URL;
 if(typeof url==="string"&&/^https:\/\/t\.me\/EmorvaBot(?:\/[A-Za-z][A-Za-z0-9_]{2,31})?$/i.test(url))return {mode:"mini-app",start:new URL(url)};
 const bot=botLinkDestination(env);
 return bot?{mode:"bot",...bot}:null;
}
const denied=()=>new ApiError(409,"This request can no longer be linked. Open a fresh request or contact support for an existing account.");
const requireEmail=async(request,env)=>{
 if(request.headers.has("authorization"))throw new ApiError(401,"Sign in on the website to manage linking.");
 const member=await emailMember(request,env);
 if(!member)throw new ApiError(401,"Sign in on the website to manage linking.");
 return member;
};

export async function onRequestGet({request,env}){
 try{
  if(!telegramLinkTransport(env))return reply({enabled:false});
  // Status is useful after either successful website sign-in. Linking writes
  // still require the original verified email owner's browser session.
  const member=await getWebsiteMember(request,env);
  if(!member)throw new ApiError(401,"Sign in on the website to manage linking.");
  if(member.telegram_user_id)return reply({enabled:true,linked:true});
  const pending=await env.DB.prepare(`SELECT id,CASE WHEN claimed_at IS NOT NULL THEN claimed_telegram_id END AS telegramAccount,expires_at AS expiresAt
   FROM staged_telegram_account_links WHERE web_member_id=? AND approved_at IS NULL
    AND expires_at>unixepoch() ORDER BY expires_at DESC LIMIT 1`).bind(member.id).first();
  return reply({enabled:true,linked:false,pending});
 }catch(error){return responseError(error);}
}

export async function onRequestPost(ctx){
 const {request,env}=ctx;
 try{
  const transport=telegramLinkTransport(env);
  if(!transport)throw new ApiError(404,"Telegram linking is not open.");
  sameOrigin(request);
  const input=await bodyJson(request,1000);
  if(input.action==="claim"||input.action==="claimBot"){
   if((input.action==="claimBot")!==(transport.mode==="bot"))throw denied();
   const {telegramId}=await authenticate(request,env,300);
   const init=new URLSearchParams(request.headers.get("authorization").slice(4));
   const hash=await hashTelegramLinkToken(init.get("start_param"));
   if(telegramId===expectedFounderId(env))throw denied();
   if(transport.mode!=="bot"&&!hash)throw denied();
   const result=await (transport.mode==="bot"
    ?env.DB.prepare(telegramBotLinkSql.claim).bind(telegramId)
    :env.DB.prepare(telegramLinkSql.claim).bind(telegramId,hash)).run();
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
   const destination=transport.start;
   destination.searchParams.set(transport.mode==="bot"?"start":"startapp",token);
   return reply({url:destination.href,id});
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
   dispatch(ctx);return reply({linked:true});
  }
  throw new ApiError(400,"Choose a linking action.");
 }catch(error){return responseError(error);}
}
