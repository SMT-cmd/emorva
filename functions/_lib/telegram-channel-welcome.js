export const welcomeChannel="@Emorva";
export const welcomeThreshold=15;
export const welcomeCooldownMs=6*60*60*1000;
export const welcomeText='💜 <b>WELCOME TO EMORVA!</b> 💜\n\nWhatever your kind of connection, you\'re in the right place. 😉\n\n💕 Dating &amp; serious relationships\n🥂 Friendship &amp; casual connections\n🔥 Friends with benefits &amp; fuck mates\n\nDiscover like-minded adults who share your interests, all in one place.\n\n📲 <a href="https://emorva.afrinethub.com.ng/app">Create your Emorva account</a>\n\n👑 <b>LADIES, THIS ONE IS FOR YOU!</b>\nEnter the Emorva Crown contest for FREE and compete for ₦420,000 in cash and other prizes. 💸🎁\n\n✨ <a href="https://emorva.afrinethub.com.ng/crown">Join Emorva Crown</a>\n\n🔞 Strictly 18+. Respect, privacy and mutual consent always.';
export const isJoined=m=>["creator","administrator","member"].includes(m?.status)||(m?.status==="restricted"&&m.is_member===true);
const isNotJoined=m=>["left","kicked"].includes(m?.status)||(m?.status==="restricted"&&m.is_member===false);
const encoder=new TextEncoder();
async function digest(secret,id,chat){
 const k=await crypto.subtle.importKey("raw",encoder.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 const b=await crypto.subtle.sign("HMAC",k,encoder.encode("emorva-welcome-v1:"+chat+":"+id));
 return Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,"0")).join("");
}
export async function welcomeTelegram(env,method,body={},transport=(url,options)=>globalThis.fetch(url,options)){
 const controller=new AbortController();
 const timer=setTimeout(()=>controller.abort(),12000);
 let r;
 try {r=await transport("https://api.telegram.org/bot"+env.TELEGRAM_BOT_TOKEN+"/"+method,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body),signal:controller.signal,redirect:"manual"});}finally{clearTimeout(timer);}
 const d=await r.json().catch(()=>null);
 if(!r.ok||d?.ok!==true){const err=Error("Telegram request failed.");err.providerStatus=r.status;err.providerMethod=method;throw err;}
 return d.result;
}
export async function postWelcome(env,chatId,transport=(url,options)=>globalThis.fetch(url,options)){
 const result=await welcomeTelegram(env,"sendMessage",{chat_id:chatId,text:welcomeText,parse_mode:"HTML",disable_web_page_preview:true,disable_notification:true},transport);
 if(String(result?.chat?.id)!==String(chatId)||!Number.isSafeInteger(result?.message_id)||result.message_id<=0)throw Error("Welcome response was not confirmed.");
 return result.message_id;
}
export async function handleChannelJoin(env,update,{now=Date.now(),transport=(url,options)=>globalThis.fetch(url,options)}={}){
 const c=update?.chat_member,old=c?.old_chat_member,next=c?.new_chat_member,user=next?.user;
 // Only the explicitly configured main broadcast channel. No DMs, replies,
 // Crown channel, groups, bot accounts, leaves or role changes.
 if(!env.DB||!env.TELEGRAM_BOT_TOKEN||!env.TELEGRAM_WEBHOOK_SECRET||
   c?.chat?.type!=="channel"||String(c.chat.username||"").toLowerCase()!=="emorva"||
   !Number.isSafeInteger(c.chat.id)||c.chat.id>=0||!Number.isSafeInteger(c.date)||
   !Number.isSafeInteger(user?.id)||user.id<=0||user.is_bot!==false||old?.user?.id!==user.id||
   !isNotJoined(old)||!isJoined(next))return false;
 const state=await env.DB.prepare("SELECT chat_id,enabled,activated_ms FROM staged_telegram_channel_welcome WHERE key='main'").bind().first();
 if(state?.enabled!==1||String(c.chat.id)!==state.chat_id||c.date*1000<Math.floor(state.activated_ms/1000)*1000||c.date*1000>now+60000)return false;
 const id=await digest(env.TELEGRAM_WEBHOOK_SECRET,user.id,c.chat.id);
 // A retry or leave/rejoin cannot increase the count. Retain only a keyed
 // pseudonym for the dedup window; raw IDs are never stored or logged.
 const added=await env.DB.prepare("INSERT INTO staged_telegram_channel_welcome_joins(digest,observed_ms) VALUES(?,?) ON CONFLICT(digest) DO NOTHING").bind(id,now).run();
 if(added.meta?.changes!==1)return false;
 // Commit an at-most-once send claim before the external call. Parallel
 // webhooks cannot post twice; a timed-out/ambiguous send is never replayed.
 const claim=await env.DB.prepare("UPDATE staged_telegram_channel_welcome SET last_attempt_ms=?,last_seq=(SELECT max(seq) FROM staged_telegram_channel_welcome_joins) WHERE key='main' AND enabled=1 AND chat_id=? AND last_attempt_ms<=? AND (SELECT count(*) FROM staged_telegram_channel_welcome_joins WHERE seq>last_seq)>=?").bind(now,state.chat_id,now-welcomeCooldownMs,welcomeThreshold).run();
 if(claim.meta?.changes!==1)return false;
 // Prune consumed pseudonyms after 90 days. Failure does not block posting.
 await env.DB.prepare("DELETE FROM staged_telegram_channel_welcome_joins WHERE observed_ms<? AND seq<=(SELECT last_seq FROM staged_telegram_channel_welcome WHERE key='main')").bind(now-90*24*60*60*1000).run().catch(()=>null);
 try{await postWelcome(env,state.chat_id,transport);return true;}catch{
  console.error(JSON.stringify({event:"telegram_channel_welcome_send_unconfirmed"}));
  return false;
 }
}
