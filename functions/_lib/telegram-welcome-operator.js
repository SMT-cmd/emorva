import {welcomeTelegram,postWelcome,welcomeChannel} from "./telegram-channel-welcome.js";
export const supportText="💜 Need help getting started?\n\nIf you’re having trouble signing up, linking Telegram or joining Emorva Crown, message our support team directly: @EmorvaSupport.\n\nWe’re here to help you.";
const url="https://emorva.pages.dev/api/telegram/welcome-setup";
const allowedWebhooks=new Set(["https://emorva.pages.dev/api/telegram/webhook","https://emorva.afrinethub.com.ng/api/telegram/webhook"]);
const out=(status,body)=>Response.json(body,{status,headers:{"cache-control":"no-store","x-robots-tag":"noindex"}});
const bytes=h=>Uint8Array.from(h.match(/../g),x=>Number.parseInt(x,16));
/** Temporary, signed, narrowly scoped release operator. The request cannot
 * choose a destination, message, webhook URL or arbitrary Telegram method. */
function diagnostic(e){
 const m=String(e?.message||"");
 const rules=[[/illegal invocation|incorrect this/i,"invocation"],[/network|connection|dns|resolve|socket|TLS|certificate/i,"network"],[/fetch failed|fetch error/i,"fetch"],[/denied|forbidden|blocked|not allowed/i,"denied"],[/invalid URL|parse URL/i,"url"],[/unsupported|not implemented/i,"unsupported"],[/signal|AbortController/i,"signal"]];
 if(e?.name==="TimeoutError"||e?.name==="AbortError")return "timeout";
 for(const [rule,label] of rules)if(rule.test(m))return label;
 return ["TypeError","ReferenceError","Error","RangeError"].includes(e?.name)?e.name:"unconfirmed";
}
export async function welcomeSetup(request,env,{now=Date.now(),transport=(url,options)=>globalThis.fetch(url,options),publicKey="",expiresAt=0}={}){
 if(request.method!=="POST"||request.url!==url||!env.DB||!env.TELEGRAM_BOT_TOKEN||!env.TELEGRAM_WEBHOOK_SECRET||
   !/^[a-f0-9]{64}$/.test(publicKey)||now>=expiresAt*1000)return out(404,{error:"Not found."});
 const ts=request.headers.get("x-emorva-operator-time")||"",signature=request.headers.get("x-emorva-operator-proof")||"";
 const action=request.headers.get("x-emorva-operator-action")||"";
 if(!["status","activate","support"].includes(action)||!/^\d{10}$/.test(ts)||Math.abs(Number(ts)*1000-now)>60000||!/^[a-f0-9]{128}$/.test(signature))return out(403,{error:"Operator proof required."});
 try{
  const key=await crypto.subtle.importKey("raw",bytes(publicKey),{name:"Ed25519"},false,["verify"]);
  const msg=["emorva-welcome-setup-v1","POST",url,action,ts].join("\n");
  if(!await crypto.subtle.verify("Ed25519",key,bytes(signature),new TextEncoder().encode(msg)))return out(403,{error:"Invalid operator proof."});
 }catch{return out(403,{error:"Invalid operator proof."});}
 if(!/^[0-9]{5,20}:[A-Za-z0-9_-]{25,100}$/.test(env.TELEGRAM_BOT_TOKEN))return out(503,{error:"Bot binding is not a valid Telegram token format."});
 const api=(name,body={})=>welcomeTelegram(env,name,body,transport);
 let step="verify";
 try{
  step="getMe";const me=await api("getMe");
  step="getChat";const chat=await api("getChat",{chat_id:welcomeChannel});
  step="getWebhookInfo";const info=await api("getWebhookInfo");
  if(!me?.is_bot||String(me.username).toLowerCase()!=="emorvabot"||chat?.type!=="channel"||
    String(chat.username).toLowerCase()!=="emorva"||!Number.isSafeInteger(chat.id)||chat.id>=0||
    !allowedWebhooks.has(info?.url)||info.has_custom_certificate===true||
    !Array.isArray(info.allowed_updates)||!info.allowed_updates.length||
    !info.allowed_updates.every(x=>typeof x==="string"))return out(409,{error:"Bot, channel or existing webhook does not match."});
  step="getChatMember";const member=await api("getChatMember",{chat_id:chat.id,user_id:me.id});
  const canPost=member?.status==="administrator"&&member.can_post_messages===true;
  const canPin=canPost&&member.can_edit_messages===true;
  step="storage";const row=await env.DB.prepare("SELECT enabled,initial_attempt_ms,initial_message_id,pinned FROM staged_telegram_channel_welcome WHERE key='main'").bind().first();
  const details={channel:"@Emorva",bot:"@EmorvaBot",subscribed:info.allowed_updates.includes("chat_member"),canPost,canPin,enabled:row?.enabled===1,initialMessageConfirmed:Number.isSafeInteger(row?.initial_message_id),pinned:row?.pinned===1};
  if(action==="status")return out(200,details);
  if(action==="support"){
   if(!canPost||row?.enabled!==1)return out(409,{error:"Main channel welcome is not enabled or posting is unavailable."});
   step="support-claim";
   const claim=await env.DB.prepare("INSERT INTO staged_telegram_support_notice(key,attempted_ms) VALUES('main',?) ON CONFLICT(key) DO NOTHING").bind(now).run();
   if(claim.meta?.changes!==1){
    const prior=await env.DB.prepare("SELECT message_id FROM staged_telegram_support_notice WHERE key='main'").bind().first();
    return Number.isSafeInteger(prior?.message_id)&&prior.message_id>0?out(200,{messageId:prior.message_id,alreadyPosted:true}):out(409,{error:"Support post was attempted; do not replay blindly."});
   }
   step="support-post";const sent=await api("sendMessage",{chat_id:chat.id,text:supportText,disable_web_page_preview:true,disable_notification:true,reply_markup:{inline_keyboard:[[{text:"Contact Emorva Support",url:"https://t.me/EmorvaSupport"}]]}});
   if(String(sent?.chat?.id)!==String(chat.id)||!Number.isSafeInteger(sent?.message_id)||sent.message_id<=0)throw Error("Support message was not confirmed.");
   await env.DB.prepare("UPDATE staged_telegram_support_notice SET message_id=? WHERE key='main' AND message_id IS NULL").bind(sent.message_id).run();
   return out(200,{messageId:sent.message_id,alreadyPosted:false});
  }
  if(!canPost)return out(409,{...details,error:"Bot needs permission to post in the main channel."});
  if(row)return out(row.enabled===1?200:409,{...details,error:row.enabled===1?undefined:"Initial send was already attempted; do not repeat blindly."});
  step="subscribe";
  if(!info.allowed_updates.includes("chat_member")){
   const updates=[...new Set([...info.allowed_updates,"chat_member"])];
   const config={url:info.url,secret_token:env.TELEGRAM_WEBHOOK_SECRET,allowed_updates:updates,drop_pending_updates:false};
   if(Number.isSafeInteger(info.max_connections)&&info.max_connections>=1&&info.max_connections<=100)config.max_connections=info.max_connections;
   await api("setWebhook",config);
   const verified=await api("getWebhookInfo");
   if(verified?.url!==info.url||!Array.isArray(verified.allowed_updates)||!updates.every(x=>verified.allowed_updates.includes(x)))return out(502,{error:"Webhook subscription was not confirmed."});
  }
  step="claim";
  const claim=await env.DB.prepare("INSERT INTO staged_telegram_channel_welcome(key,chat_id,initial_attempt_ms,last_attempt_ms) VALUES('main',?,?,?) ON CONFLICT(key) DO NOTHING").bind(String(chat.id),now,now).run();
  if(claim.meta?.changes!==1)return out(409,{error:"Initial welcome already claimed."});
  step="post";
  const messageId=await postWelcome(env,String(chat.id),transport);
  await env.DB.prepare("UPDATE staged_telegram_channel_welcome SET initial_message_id=?,enabled=1,activated_ms=? WHERE key='main' AND enabled=0").bind(messageId,now).run();
  let pinned=false;
  if(canPin){
   try{
    pinned=await api("pinChatMessage",{chat_id:chat.id,message_id:messageId,disable_notification:true})===true;
    if(pinned)await env.DB.prepare("UPDATE staged_telegram_channel_welcome SET pinned=1 WHERE key='main'").bind().run();
   }catch{/* Recurring welcomes still work if pinning fails. */}
  }
  return out(200,{...details,subscribed:true,enabled:true,initialMessageConfirmed:true,pinned});
 }catch(e){return out(502,{error:"Telegram or storage did not confirm the operation. Check status; do not repeat an ambiguous send.",step,providerStatus:Number.isInteger(e?.providerStatus)?e.providerStatus:null,cause:diagnostic(e)});}
}
