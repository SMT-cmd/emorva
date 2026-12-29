import {deliverQueuedCheck} from "../_lib/age-alerts.js";
import {telegramAlbumEnabled} from "../_lib/telegram-album.js";
const origins=["https://emorva.pages.dev","https://emorva.afrinethub.com.ng"];
let cached;
async function readBot(token){
 const read=async method=>{
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),8000);
  try{
   const response=await fetch("https://api.telegram.org/bot"+token.trim()+"/"+method,{
    method:"POST",headers:{"content-type":"application/json"},body:"{}",redirect:"manual",signal:controller.signal
   });
   if(!response.ok)return {issue:[401,404].includes(response.status)?"unauthorized":response.status===429?"rate_limited":"http_"+response.status};
   const data=await response.json();
   return data.ok && data.result ? data.result : {issue:"invalid_response"};
  }catch{return {issue:controller.signal.aborted?"timeout":"unreachable"};}
  finally{clearTimeout(timer);}
 };
 const [bot,hook,menu]=await Promise.all(["getMe","getWebhookInfo","getChatMenuButton"].map(read));
 const accepts=type=>!hook.allowed_updates?.length||hook.allowed_updates.includes(type);
 const issues=[bot,hook,menu].map(v=>v.issue||null);
 return {
  identity:bot.issue?null:bot.is_bot===true && bot.username?.toLowerCase()==="emorvabot",
  webhook:hook.issue?null:origins.some(url=>hook.url===url+"/api/telegram/webhook")&&accepts("message")&&accepts("callback_query"),
  menu:menu.issue?null:menu.type==="web_app"&&origins.some(url=>menu.web_app?.url===url+"/app"),
  recentDeliveryError:hook.issue?null:!!hook.last_error_date&&hook.last_error_date>Date.now()/1000-900,
  ...(issues.some(Boolean)?{issues}:{}),
 };
}
async function status(env){
 if(cached?.until>Date.now())return cached.pending;
 const pending=(async()=>{
  const cache=globalThis.caches?.default;
  const key=new Request(origins[0]+"/api/health?telegram=2");
  try{const hit=await cache?.match(key);if(hit)return await hit.json();}catch{/* Cache misses must not prevent checks. */}
  const state=await readBot(env.TELEGRAM_BOT_TOKEN);
  try{await cache?.put(key,Response.json(state,{headers:{"cache-control":"public,max-age=300"}}));}catch{/* Return the live provider result. */}
  return state;
 })().catch(()=>({unavailable:true}));
 cached={until:Date.now()+300000,pending};
 return pending;
}
export async function onRequestGet(ctx){
 const {env,request}=ctx;
 const url=new URL(request.url),production=origins.includes(url.origin);
 const guarded=env.MEMBER_BLOCKING_GUARDS_REQUIRED==="true"&&env.WEBSITE_CONNECTIONS_ENABLED==="true";
 const check=production && url.searchParams.get("telegram")==="1"&&env.TELEGRAM_BOT_TOKEN;
 if(check&&url.origin===origins[1]&&ctx.waitUntil)ctx.waitUntil(deliverQueuedCheck(env).catch(()=>console.warn("age_check_deferred")));
 return Response.json({ok:true,service:"emorva",environment:production?"production":"preview",
  paymentsEnabled:false,
  creditCheckoutEnabled:env.EMORVA_DIRECT_CONNECTIONS_ENABLED!=="true"&&guarded&&env.WEBSITE_CHECKOUT_ENABLED==="true"&&env.WEBSITE_CREDIT_RECEIPTS_ENABLED==="true",
  contactSharingEnabled:guarded&&env.WEBSITE_CONTACT_RELEASE_ENABLED==="true",
  telegramAlbumsEnabled:telegramAlbumEnabled(env),
  ...(check?{telegram:await status(env)}:{}),checkedAt:new Date().toISOString()
 },{headers:{"cache-control":"no-store"}});
}
