import {boundedBody} from "./auth.js";
import {welcomeTelegram} from "./telegram-channel-welcome.js";

const url="https://emorva.pages.dev/api/telegram/flyer-post";
const encoder=new TextEncoder();
const hex=x=>Array.from(new Uint8Array(x),b=>b.toString(16).padStart(2,"0")).join("");
const fromHex=x=>Uint8Array.from(x.match(/../g),s=>parseInt(s,16));
const out=(status,body)=>Response.json(body,{status,headers:{"cache-control":"no-store","x-robots-tag":"noindex"}});
export const flyerSlots=Object.freeze({
 general:Object.freeze({notBefore:Date.parse("2026-12-27T17:00:00Z"),len:1715115,digest:"ffededceb3b8ad3e37ee7b2e187e0fef6194ba550b87437490caad85f548feaa",caption:"💜 FIND YOUR KIND OF CONNECTION.\nRelationships, friends with benefits, fuckmates and even more connection types. Discover like-minded adults, at your pace and with mutual consent.\n\nCreate your free account: https://emorva.afrinethub.com.ng/app\n\nInvite your friends to our community: https://t.me/Emorva\n🔞 18+ only."}),
 crown:Object.freeze({notBefore:Date.parse("2026-12-27T19:00:00Z"),len:577684,digest:"9c4bae49285b826da958332244cc1c901dd96ba719dd11294e71e68bd87f2fd1",caption:"👑 EMORVA CROWN\nLadies, your moment is here! Enter FREE and compete for ₦420,000 in cash and business benefits.\n\nJoin: https://emorva.afrinethub.com.ng/crown\nShare this flyer with your friends and invite them to join.\n\n18+ only. Minimum 1,500 valid votes per qualifying winner. Contest terms apply."})
});
function permittedKey(key){return key==="general"||key==="crown";}
export async function flyerPost(request,env,{publicKey="",expiresAt=0,now=Date.now(),slots=flyerSlots,transport=(u,o)=>globalThis.fetch(u,o)}={}){
 if(request.method!=="POST"||request.url!==url||now>=expiresAt*1000||!/^[a-f0-9]{64}$/.test(publicKey)||!env.DB||!env.TELEGRAM_BOT_TOKEN)return out(404,{error:"Not found."});
 const action=request.headers.get("x-emorva-flyer-action")||"",ts=request.headers.get("x-emorva-flyer-time")||"",signature=request.headers.get("x-emorva-flyer-proof")||"";
 if(!permittedKey(action)||!/^\d{10}$/.test(ts)||Math.abs(Number(ts)*1000-now)>60000||!/^[a-f0-9]{128}$/.test(signature))return out(403,{error:"Operator proof required."});
 const slot=slots[action];
 try{
  const key=await crypto.subtle.importKey("raw",fromHex(publicKey),{name:"Ed25519"},false,["verify"]);
  if(!await crypto.subtle.verify("Ed25519",key,fromHex(signature),encoder.encode(["emorva-flyer-v1","POST",url,action,ts,slot.digest].join("\n"))))return out(403,{error:"Invalid proof."});
 }catch{return out(403,{error:"Invalid proof."});}
 if(now<slot.notBefore)return out(409,{error:"Scheduled post is not due yet."});
 let bytes;
 try{bytes=await boundedBody(request,slot.len);}
 catch(e){return out(e?.status===413?413:400,{error:"Invalid artwork size."});}
 if(bytes.byteLength!==slot.len||hex(await crypto.subtle.digest("SHA-256",bytes))!==slot.digest)return out(400,{error:"Artwork does not match approved file."});
 let step="status";
 try{
  const db=env.DB,prior=await db.prepare("SELECT attempted_ms,message_id FROM staged_telegram_flyer_posts WHERE key=?").bind(action).first();
  if(prior)return Number.isSafeInteger(prior.message_id)&&prior.message_id>0?out(200,{messageId:prior.message_id,alreadyPosted:true}):out(409,{error:"Post previously attempted. Do not replay."});
  const state=await db.prepare("SELECT chat_id,enabled FROM staged_telegram_channel_welcome WHERE key='main'").bind().first();
  if(state?.enabled!==1)return out(409,{error:"Main welcome channel is unavailable."});
  step="verify";const api=(m,b={})=>welcomeTelegram(env,m,b,transport);
  const me=await api("getMe"),chat=await api("getChat",{chat_id:"@Emorva"});
  if(me?.is_bot!==true||String(me.username).toLowerCase()!=="emorvabot"||chat?.type!=="channel"||String(chat.username).toLowerCase()!=="emorva"||String(chat.id)!==state.chat_id)return out(409,{error:"Channel or bot mismatch."});
  const member=await api("getChatMember",{chat_id:chat.id,user_id:me.id});
  if(member?.status!=="administrator"||member.can_post_messages!==true)return out(409,{error:"Bot cannot post in channel."});
  step="claim";const claimed=await db.prepare("INSERT INTO staged_telegram_flyer_posts(key,attempted_ms) VALUES (?,?) ON CONFLICT(key) DO NOTHING").bind(action,now).run();
  if(claimed.meta?.changes!==1)return out(409,{error:"Post already claimed; check delivery."});
  step="sendPhoto";const form=new FormData();form.append("chat_id",String(chat.id));form.append("photo",new Blob([bytes],{type:"image/png"}),"emorva-"+action+".png");form.append("caption",slot.caption);form.append("disable_notification","true");
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),25000);
  let response;try{response=await transport("https://api.telegram.org/bot"+env.TELEGRAM_BOT_TOKEN+"/sendPhoto",{method:"POST",body:form,signal:controller.signal,redirect:"manual"});}finally{clearTimeout(timer);}
  const d=await response.json().catch(()=>null),sent=d?.result;
  if(!response.ok||d?.ok!==true||String(sent?.chat?.id)!==String(chat.id)||!Number.isSafeInteger(sent?.message_id)||sent.message_id<=0||!Array.isArray(sent?.photo)||sent.photo.length===0)return out(502,{error:"Telegram did not confirm a photo post. Do not replay.",step,providerStatus:response.status});
  await db.prepare("UPDATE staged_telegram_flyer_posts SET message_id=? WHERE key=? AND message_id IS NULL").bind(sent.message_id,action).run();
  return out(200,{messageId:sent.message_id,alreadyPosted:false});
 }catch{return out(502,{error:"The operation was not confirmed; check the recorded state before retrying.",step});}
}
