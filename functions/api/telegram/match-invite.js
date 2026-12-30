import {welcomeTelegram,welcomeChannel} from "../../_lib/telegram-channel-welcome.js";
const key="match-invite-dec30-v1";
export async function onRequestPost({env,request}){
 const proof=request.headers.get("x-invite-proof")||"";
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(proof))),x=>x.toString(16).padStart(2,"0")).join("");
 if(Date.now()>1798625490959||digest!=="ee0df5f51f62498c28dc3fc3820026252be4f37e18d7b3ea66c7aed849564351")return new Response(null,{status:404});
 const bot=await welcomeTelegram(env,"getMe");
 if(bot.username!=="EmorvaBot"||welcomeChannel!=="@Emorva")return new Response(null,{status:409});
 const claimed=await env.DB.prepare("INSERT OR IGNORE INTO emorva_channel_flyer_reposts(post_key,source_id,attempted_ms) VALUES(?,21,?)").bind(key,Date.now()).run();
 if(!claimed.meta.changes)return new Response(null,{status:409});
 const text='💜 <b>Someone worth meeting could be closer than you think.</b>\n\nWith Emorva’s automated sign-up, you can get started without messaging an admin. Create your profile, choose your interests and submit your age check.\n\nOnce approved, explore people near you. Link Telegram to add photos and videos to your private album.\n\nWe’re growing our community so you can meet more people closer to home.\n\n<a href="https://t.me/Emorva/21">Watch the matchmaking guide</a>  ·  <a href="https://emorva.afrinethub.com.ng/sign-in/email?mode=signup&amp;return=%2Fapp">Join Emorva free</a>\n18+ only';
 const r=await welcomeTelegram(env,"sendMessage",{chat_id:welcomeChannel,text,parse_mode:"HTML",link_preview_options:{is_disabled:true}});
 await env.DB.prepare("UPDATE emorva_channel_flyer_reposts SET message_id=? WHERE post_key=?").bind(r.message_id,key).run();
 return Response.json({id:r.message_id,channel:r.chat.username,links:r.entities.filter(x=>x.url).map(x=>x.url)});
}
