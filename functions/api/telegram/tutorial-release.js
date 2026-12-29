import {welcomeTelegram} from "../../_lib/telegram-channel-welcome.js";
async function digest(data){
 return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",data)),x=>x.toString(16).padStart(2,"0")).join("");
}
export async function onRequestPost({request,env}){
 const denied=()=>new Response("Unavailable",{status:403});
 const url=new URL(request.url);
 if(url.hostname!=="emorva.afrinethub.com.ng"||Date.now()>=1798588020000||await digest(new TextEncoder().encode(request.headers.get("x-tutorial-key")||""))!=="2a7bcb51791bafabf439771a6ecadc84cfb589de62ab554c890486a74ca5ce41")return denied();
 const kind=url.searchParams.get("guide");
 if(!["Crown","Matchmaking"].includes(kind))return denied();
 const crown=kind==="Crown",size=crown?8688917:10804753;
 if(Number(request.headers.get("content-length"))!==size)return new Response("Size mismatch",{status:400});
 const video=await request.arrayBuffer();
 if(video.byteLength!==size||await digest(video)!==(crown?"a45e0b73b488b8b332378946249b7fd7ac6930d48b4da69eb37b941d855eb5cf":"37ac3dc197e43e93ac3fb6c1f8ac34e54aa8d321d7f0a9add6fd45d8dba02d8d"))return denied();
 const me=await welcomeTelegram(env,"getMe"),chat=await welcomeTelegram(env,"getChat",{chat_id:"@Emorva"});
 if(!me.is_bot||me.username?.toLowerCase()!=="emorvabot"||chat.type!=="channel"||chat.username?.toLowerCase()!=="emorva"||chat.id!==-1005967151190)return denied();
 const role=await welcomeTelegram(env,"getChatMember",{chat_id:chat.id,user_id:me.id});
 if(!role.can_post_messages)return denied();
 const form=new FormData();
 form.append("chat_id",String(chat.id));
 form.append("video",new Blob([video],{type:"video/mp4"}),"Emorva-"+kind+".mp4");
 form.append("supports_streaming","true");
 form.append("parse_mode","HTML");
 form.append("caption",crown?`👑 <b>How to join Emorva Crown</b>

Watch this one-minute guide to enter free, upload your portrait and share your voting link after approval. Open to women aged 18 and over.

<a href="https://emorva.afrinethub.com.ng/crown#join-crown">Enter Emorva Crown free</a>`:`💜 <b>How to join Emorva Matchmaking</b>

Follow along to create your profile, link Telegram, choose your interests and turn on discovery after approval. For adults aged 18 and over.

<a href="https://emorva.afrinethub.com.ng/sign-in/email?mode=signup&amp;return=%2Fapp">Create your free matchmaking profile</a>`);
 if(crown)return denied();
 const rec=await env.DB.prepare("SELECT message_id FROM emorva_channel_flyer_reposts WHERE post_key='tutorial-20261229-Matchmaking'").first();
 if(rec?.message_id!==21)return denied();
 form.append('message_id','21');
 form.append('media',JSON.stringify({type:'video',media:'attach://video',duration:75,width:1080,height:1920,supports_streaming:true,caption:form.get('caption'),parse_mode:'HTML'}));
 form.delete('caption');form.delete('parse_mode');form.delete('supports_streaming');
 const response=await fetch("https://api.telegram.org/bot"+env.TELEGRAM_BOT_TOKEN+"/editMessageMedia",{method:"POST",body:form,redirect:"manual"});
 const data=await response.json(),m=data.result;
 if(!data.ok||m?.chat?.id!==chat.id||m.message_id!==21)return Response.json({error:data.description||"Unconfirmed"},{status:502});
 return Response.json({id:m.message_id,duration:m.video?.duration,bytes:m.video?.file_size,channel:m.chat.username,link:m.caption_entities?.find(e=>e.type==="text_link")?.url});
}