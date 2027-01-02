import {welcomeTelegram} from "./telegram-channel-welcome.js";
import {alertDevices} from "./browser-alerts.js";
import {onRequestGet as gallery} from "../api/crown.js";
const origin="https://emorva.afrinethub.com.ng";
export async function once(env,event,send){
 const db=env.DB;
 const claim=await db.prepare("INSERT OR IGNORE INTO review_delivery(event,state,at) VALUES(?,'sending',unixepoch())").bind(event).run();
 if(!claim.meta.changes)return;
 let mid=null;
 try{mid=await send()}catch{}
 await db.prepare("UPDATE review_delivery SET state=?,mid=?,at=unixepoch() WHERE event=?").bind(mid?"sent":"check",mid||null,event).run();
}
export async function direct(env,chat,text,label,path){
 if(!/^[1-9][0-9]{0,15}$/.test(chat)||env.TELEGRAM_MEMBER_NOTIFICATIONS_ENABLED!=="true")return null;
 const r=await welcomeTelegram(env,"sendMessage",{chat_id:String(chat),text,protect_content:true,reply_markup:{inline_keyboard:[[{text:label,url:origin+path}]]}});
 return r?.chat?.type==="private"&&String(r.chat.id)===String(chat)?r.message_id:null;
}
export async function deliverResults(env){
 const {results}=await env.DB.prepare(`SELECT n.id,n.kind,n.source,m.id member,m.telegram_user_id chat,
 EXISTS(SELECT 1 FROM browser_alerts b WHERE b.member_id=m.id) push,
 EXISTS(SELECT 1 FROM manual_age_reviews r WHERE r.member_id=m.id AND r.state='passed' AND r.consent_version IN ('manual-v1-telegram','manual-v2-agent-telegram')) opted
 FROM member_notices n JOIN members m ON m.id=n.member_id
 WHERE n.kind IN ('passed','published') AND m.status='active' AND m.adult_assurance_status='passed' AND n.created>unixepoch()-604800
 AND ((push AND NOT EXISTS(SELECT 1 FROM review_delivery WHERE event='push:'||n.id))
 OR (n.kind='published' AND opted AND m.telegram_user_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM review_delivery WHERE event='vote:'||n.id)))
 ORDER BY n.id DESC LIMIT 6`).all();
 let b;
 for(const n of results){
  if(n.kind==="published"){
   b??=await (await gallery({env,request:new Request(origin+"/api/crown")})).json();
   if(!b.liveCheckout||b.phase!=="open"||b.sandbox||!b.entries?.some(e=>e.slug===n.source))continue;
   const found=await env.CROWN_BUILD_WAVE_DB.prepare("SELECT 1 FROM crown_entries e JOIN crown_photos p ON p.photo_key=e.photo_key WHERE e.round_id=? AND e.slug=? AND e.member_id=? AND e.approved_ms IS NOT NULL AND e.withdrawn_ms IS NULL AND length(p.jpeg)>0").bind(b.round,n.source,n.member).first();
   if(!found)continue;
   if(n.opted&&n.chat&&env.TELEGRAM_MEMBER_NOTIFICATIONS_ENABLED==="true")await once(env,"vote:"+n.id,()=>direct(env,n.chat,
    "Your age is verified and your Crown portrait is approved. Your entry is live! Open your page and share the link with friends so they can vote for you. 💜",
    "Open my voting page","/vote/"+encodeURIComponent(b.round)+"/"+encodeURIComponent(n.source)));
  }
  if(n.push)await once(env,"push:"+n.id,async()=>await alertDevices(env,n.member,"",[])?1:null);
 }
}
