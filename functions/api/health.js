import {telegramAlbumEnabled} from "../_lib/telegram-album.js";
const origins=["https://emorva.pages.dev","https://emorva.afrinethub.com.ng"];
let cached;
async function readBot(token){
 const read=async method=>{
  const response=await fetch("https://api.telegram.org/bot"+token+"/"+method,{
   method:"POST",redirect:"error",signal:AbortSignal.timeout(5500)
  });
  if(!response.ok)throw Error();
  const data=await response.json();
  if(!data.ok)throw Error();
  return data.result;
 };
 try{
  const [bot,hook,menu]=await Promise.all(["getMe","getWebhookInfo","getChatMenuButton"].map(read));
  const accepts=type=>!hook.allowed_updates?.length||hook.allowed_updates.includes(type);
  return {
   identity:bot.is_bot===true && bot.username?.toLowerCase()==="emorvabot",
   webhook:origins.some(url=>hook.url===url+"/api/telegram/webhook")&&accepts("message")&&accepts("callback_query"),
   menu:menu.type==="web_app"&&origins.some(url=>menu.web_app?.url===url+"/app"),
   recentDeliveryError:!!hook.last_error_date&&hook.last_error_date>Date.now()/1000-900
  };
 }catch{return {unavailable:true};}
}
async function status(env){
 if(cached?.until>Date.now())return cached.pending;
 const pending=(async()=>{
  const cache=globalThis.caches?.default;
  const key=new Request(origins[0]+"/api/health?telegram=1");
  const hit=await cache?.match(key);
  if(hit)return hit.json();
  const state=await readBot(env.TELEGRAM_BOT_TOKEN);
  await cache?.put(key,Response.json(state,{headers:{"cache-control":"public,max-age=300"}}));
  return state;
 })().catch(()=>({unavailable:true}));
 cached={until:Date.now()+300000,pending};
 return pending;
}
export async function onRequestGet({env,request}){
 const url=new URL(request.url),production=origins.includes(url.origin);
 const guarded=env.MEMBER_BLOCKING_GUARDS_REQUIRED==="true"&&env.WEBSITE_CONNECTIONS_ENABLED==="true";
 const check=production && url.searchParams.get("telegram")==="1"&&env.TELEGRAM_BOT_TOKEN;
 return Response.json({ok:true,service:"emorva",environment:production?"production":"preview",
  paymentsEnabled:false,
  creditCheckoutEnabled:guarded&&env.WEBSITE_CHECKOUT_ENABLED==="true"&&env.WEBSITE_CREDIT_RECEIPTS_ENABLED==="true",
  contactSharingEnabled:guarded&&env.WEBSITE_CONTACT_RELEASE_ENABLED==="true",
  telegramAlbumsEnabled:telegramAlbumEnabled(env),
  ...(check?{telegram:await status(env)}:{}),checkedAt:new Date().toISOString()
 },{headers:{"cache-control":"no-store"}});
}
