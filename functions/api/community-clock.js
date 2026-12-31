import {tick} from "../_lib/community-scheduler.js";
import {query} from "../_lib/community.js";
export async function onRequestPost({request,env}){
 if(request.headers.has('x-guide-upload'))return stage(request,env);
 const token=request.headers.get("x-community-clock");
 if(!token||token.length!==72)return new Response(null,{status:403});
 const proof=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token))),b=>b.toString(16).padStart(2,"0")).join("");
 if(!(await query(env,"DELETE FROM community_clock WHERE proof=? AND expires>=unixepoch()",proof).run()).meta.changes)return new Response(null,{status:403});
 if(request.headers.get("x-start-private-timer")==="yes"){
  const ready=await env.COMMUNITY_TIMER.fetch("https://timer/health");
  if(!ready.ok)return new Response(null,{status:503});
  return Response.json(await ready.json());
 }
 await tick(env);
 await tutorials(env,Date.now()).catch(()=>console.warn("Tutorial preflight incomplete"));
 await query(env,"INSERT OR REPLACE INTO community_log(slot,at,state) VALUES('heartbeat',unixepoch(),'ok')").run();
 return new Response(null,{status:204});
}
import {welcomeTelegram} from "../_lib/telegram-channel-welcome.js";

// One-off mobile walkthroughs. No client can choose a recipient, caption or send time.
const first=Date.parse('2026-12-31T10:05:00+01:00'), end=first+2*3600000;
const guides=[
 {name:'Matchmaking',size:5561160,hash:'b5726b16c0803117e8ebd1c73d20b933206305dd398ef0625b6cd80cd63abdb3',button:'Set up matchmaking',path:'/app',
 caption:`💜 How to set up matchmaking on Emorva

Someone nearby might be looking for the same thing you are. Follow the video to get started.

1. Tap Create an account, or sign in. New members, confirm the code sent to your email.
2. Add your name, age, gender and location. Choose what you’re looking for and save your profile.
3. Submit your headshot and ID privately for age review. You can keep setting up while you wait.
4. Open Photos & videos and link Telegram. Tap Start in @EmorvaBot, then return to Emorva and approve the link.
5. Choose your Discover photo and submit it for review. Only an approved Discover photo appears in search.
6. Once your age is confirmed, open Discover → Browse everyone. Choose a location or leave it blank to search nationwide.

18+ only. Never post your ID in the group.`},
 {name:'Crown',size:5482812,hash:'1c08dc41b214a421471e1ef05ff75d60e80b61ae2237068e64dccb180063b181',button:'Enter Crown free',path:'/crown',
 caption:`👑 How to register for Emorva Crown

Free entry for women aged 18 and over. Follow the video to enter.

1. Tap Enter Crown free. Create your account and confirm your email, or sign in if you already have one.
2. Add your public name and age. Confirm you’re a woman aged 18 or older.
3. Upload a clear portrait and adjust the framing.
4. Read the photo agreement and contest rules. The Telegram announcement is optional.
5. Tap Send for review. If you haven’t verified your age, submit your headshot and ID privately on Emorva.

Once your age and portrait are approved, open your contestant page and share your voting link. 💜`}
];
const slot=g=>'tutorial-20261231-'+g.name;
async function digest(data){
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),x=>x.toString(16).padStart(2,'0')).join('');
}
async function stage(request,env){
 const g=guides.find(x=>x.name===request.headers.get('x-tutorial'));
 if(!g||Date.now()>first+3600000||request.headers.get('content-length')!==String(g.size)||
 await digest(new TextEncoder().encode(request.headers.get('x-guide-upload')))!=='b2719a250e7331860097ab200bdc33276f9ef06a5388ee54557ea5a123d82110')return new Response(null,{status:403});
 const bytes=await request.arrayBuffer();
 if(bytes.byteLength!==g.size||await digest(bytes)!==g.hash)return new Response(null,{status:400});
 const key=mediaKey(g);
 if(!await env.PROFILE_MEDIA.head(key)&&!await query(env,"SELECT 1 FROM community_log WHERE slot=?",slot(g)).first())
  await env.PROFILE_MEDIA.put(key,bytes,{httpMetadata:{contentType:'video/mp4'},sha256:g.hash});
 return new Response(null,{status:204});
}
const mediaKey=g=>'tutorials/20261231/'+g.hash+'.mp4';
async function tutorials(e,now){
 if(now<first||now>=end)return;
 const q=(sql,...args)=>query(e,sql,...args);
 const prior=await q('SELECT state,at FROM community_log WHERE slot=?',slot(guides[0])).first();
 if(prior&&(prior.state!=='sent'||Math.floor(now/300000)<Math.floor(prior.at/300)+12))return;
 if(!prior&&now>=first+3600000)return;
 const g=guides[prior?1:0],key=slot(g);
 if(await q('SELECT 1 FROM community_log WHERE slot=?',key).first())return;
 const dest=await q("SELECT chat_id FROM staged_telegram_channel_welcome WHERE key='main' AND enabled=1").first();
 if(!dest)return;
 if(!prior&&(await e.PROFILE_MEDIA.head(mediaKey(guides[1])))?.size!==guides[1].size)return;
 const source=await e.PROFILE_MEDIA.get(mediaKey(g));
 if(source?.size!==g.size)return;
 const video=new Blob([await source.arrayBuffer()],{type:'video/mp4'});
 if(video.size!==g.size||await digest(await video.arrayBuffer())!==g.hash)return;
 const chat=await welcomeTelegram(e,'getChat',{chat_id:dest.chat_id});
 if(chat?.type!=='channel'||chat.username?.toLowerCase()!=='emorva'||String(chat.id)!==dest.chat_id)return;
 const body=new FormData();
 body.set('chat_id',dest.chat_id);
 body.set('video',video,'Emorva-'+g.name+'.mp4');
 body.set('caption',g.caption);
 body.set('supports_streaming','true');
 body.set('reply_markup',JSON.stringify({inline_keyboard:[[{text:g.button,url:'https://emorva.afrinethub.com.ng'+g.path}]]}));
 const claim=await q("INSERT OR IGNORE INTO community_log(slot,at,state) SELECT ?,unixepoch(),'sending' WHERE NOT EXISTS(SELECT 1 FROM community_log WHERE slot<>'heartbeat' AND at>unixepoch()-240) AND EXISTS(SELECT 1 FROM community_controls WHERE id=1 AND paused=0)",key).run();
 if(!claim.meta.changes)return;
 try{
  const response=await fetch('https://api.telegram.org/bot'+e.TELEGRAM_BOT_TOKEN+'/sendVideo',{method:'POST',body,redirect:'error',signal:AbortSignal.timeout(35000)});
  const r=await response.json();
  if(!r.ok||!r.result?.video||!r.result.message_id||String(r.result.chat.id)!==dest.chat_id)throw Error();
  await q("UPDATE community_log SET state='sent',mid=?,at=unixepoch() WHERE slot=?",r.result.message_id,key).run();
  await e.PROFILE_MEDIA.delete(mediaKey(g));
 }catch{await q("UPDATE community_log SET state='check' WHERE slot=? AND state='sending'",key).run()}
}
