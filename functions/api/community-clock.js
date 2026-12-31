import {tick} from "../_lib/community-scheduler.js";
import {query} from "../_lib/community.js";
export async function onRequestPost({request,env}){
 if(request.headers.has("x-attachment-33"))return attachTutorial(request,env);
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
const first=Date.parse('2026-12-31T10:10:00+01:00'), end=first+2*3600000;
const guides=[
 {name:'Matchmaking',button:'Set up matchmaking',path:'/app',
 caption:`💜 How to set up matchmaking on Emorva

Someone nearby could be looking for the same kind of connection. Here’s how to meet them.

1. Tap “Set up matchmaking” below. Sign in or create an account. If you’re new, enter the code sent to your email.
2. Add your name, age, gender and location. Choose what you’re looking for and save your profile.
3. Submit your headshot and ID privately for age review. You can keep setting up while you wait.
4. Go to Menu → Photos & videos and link Telegram. Tap Start in @EmorvaBot, then return to Emorva and approve the link.
5. Return to Photos & videos. Upload your Discover photo and submit it for review. You can also add photos and videos to your private album.
6. Leave “Show me in Discover” on so people can find you. Once your age is approved, tap Discover → Browse everyone. Choose a location or leave it blank to search nationwide.

18+ only. Keep your ID private.`},
 {name:'Crown',button:'Open Emorva Crown',path:'/crown',
 caption:`👑 How to register for Emorva Crown

Free entry for women aged 18 and over.

1. Open Crown below and tap “Enter Crown free”. Create your account and confirm your email, or sign in if you already have one.
2. Add your public name and age. Tick the eligibility box if it applies to you.
3. Upload a clear portrait and adjust the framing.
4. Read and accept the photo agreement and contest rules. The Telegram announcement is optional.
5. Tap Send for review. If you haven’t verified your age, submit your headshot and ID privately on Emorva.

Once your age and portrait are approved, share your voting link. 💜`}
];
const slot=g=>'tutorial-20261231-'+g.name;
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
 const chat=await welcomeTelegram(e,'getChat',{chat_id:dest.chat_id});
 if(chat?.type!=='channel'||chat.username?.toLowerCase()!=='emorva'||String(chat.id)!==dest.chat_id)return;
 const claim=await q("INSERT OR IGNORE INTO community_log(slot,at,state) SELECT ?,unixepoch(),'sending' WHERE NOT EXISTS(SELECT 1 FROM community_log WHERE slot<>'heartbeat' AND at>unixepoch()-240) AND EXISTS(SELECT 1 FROM community_controls WHERE id=1 AND paused=0)",key).run();
 if(!claim.meta.changes)return;
 try{
  const result=await welcomeTelegram(e,'sendMessage',{chat_id:dest.chat_id,text:g.caption,
   link_preview_options:{is_disabled:true},reply_markup:{inline_keyboard:[[{text:g.button,url:'https://emorva.afrinethub.com.ng'+g.path}]]}});
  if(!result?.message_id||String(result.chat.id)!==dest.chat_id)throw Error();
  await q("UPDATE community_log SET state='sent',mid=?,at=unixepoch() WHERE slot=?",result.message_id,key).run();
 }catch{await q("UPDATE community_log SET state='check' WHERE slot=? AND state='sending'",key).run()}
}

async function attachTutorial(request,e){
 const deny=()=>new Response(null,{status:403});
 const hash=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join('');
 if(Date.now()>Date.parse('2026-12-31T11:05:00+01:00')||await hash(new TextEncoder().encode(request.headers.get('x-attachment-33')))!=='86f7f51c5b39c972d9a2bb6224f082a294ece9192d23c0b21adce090d90b7027')return deny();
 if(request.headers.get('x-reconcile')==='yes'){
  const out=[];
  for(const mid of [33,34,35]){
   const page=await fetch("https://t.me/Emorva/"+mid+"?embed=1&mode=tme",{redirect:'manual'});
   const html=await page.text();
   out.push({mid,status:page.status,post:html.includes('data-post="Emorva/'+mid+'"'),video:html.includes('<video'),ours:html.includes('Watch how to set up your profile'),guide:html.includes("How to set up matchmaking"),tag:html.includes('https://t.me/Emorva/33'),missing:/Post not found|Message not found/i.test(html),timeout:typeof AbortSignal.timeout});
  }
  return Response.json(out)
 }
 const bytes=await request.arrayBuffer();
 if(bytes.byteLength!==5561160||await hash(bytes)!=='b5726b16c0803117e8ebd1c73d20b933206305dd398ef0625b6cd80cd63abdb3')return deny();
 const q=(sql,...args)=>query(e,sql,...args),key='tutorial-20261231-Matchmaking-reply33';
 const dest=await q("SELECT chat_id FROM staged_telegram_channel_welcome WHERE key='main' AND enabled=1").first();
 if(!dest)return deny();
 const chat=await welcomeTelegram(e,'getChat',{chat_id:dest.chat_id});
 const me=await welcomeTelegram(e,'getMe');
 if(chat?.type!=='channel'||chat.username?.toLowerCase()!=='emorva'||String(chat.id)!==dest.chat_id||me?.username?.toLowerCase()!=='emorvabot')return deny();
 const form=new FormData();
 form.set('chat_id',dest.chat_id);
 form.set('reply_parameters',JSON.stringify({message_id:33,allow_sending_without_reply:false}));
 form.set('video',new Blob([bytes],{type:'video/mp4'}),'Emorva-Matchmaking-Mobile.mp4');
 form.set('caption','💜 Watch how to set up your profile, add your photos and discover people near you.\n\n<a href="https://t.me/Emorva/33">Follow the step-by-step guide</a>');
 form.set('parse_mode','HTML');
 form.set('supports_streaming','true');
 form.set('reply_markup',JSON.stringify({inline_keyboard:[[{text:'Set up matchmaking',url:'https://emorva.afrinethub.com.ng/app'}]]}));
 const wire=new Response(form);
 const body=await wire.arrayBuffer();
 const claim=await q("UPDATE community_log SET at=unixepoch(),state='uploading' WHERE slot=? AND state='check' AND mid IS NULL AND EXISTS(SELECT 1 FROM community_log WHERE slot='tutorial-20261231-Matchmaking' AND state='sent' AND mid=33) AND EXISTS(SELECT 1 FROM community_controls WHERE id=1 AND paused=0)",key).run();
 if(!claim.meta.changes)return new Response(null,{status:409});
 let phase='upload';
 try{
  const r=await fetch('https://api.telegram.org/bot'+e.TELEGRAM_BOT_TOKEN+'/sendVideo',{method:'POST',headers:{'content-type':wire.headers.get('content-type')},body,redirect:'manual'});
  phase='telegram-'+r.status;
  const a=await r.json(),m=a.result;
  phase='receipt-'+String(m?.message_id||0);
  if(a.ok===false){await q("UPDATE community_log SET state='rejected' WHERE slot=?",key).run();return Response.json({status:a.error_code,reason:String(a.description).slice(0,120)},{status:422})}
  if(!a.ok||!m?.video||!m.message_id||String(m.chat.id)!==dest.chat_id)throw Error();
  const reply=m.reply_to_message?.message_id;phase='record-'+m.message_id;
  await q("UPDATE community_log SET state=?,mid=?,at=unixepoch(),post=? WHERE slot=?",reply===33?'sent':'check',m.message_id,JSON.stringify({reply:reply??null,duration:m.video.duration}),key).run();
  return Response.json({mid:m.message_id,reply:reply??null,duration:m.video.duration});
 }catch(err){
  const info={phase,error:err.name,detail:String(err.message).replaceAll(e.TELEGRAM_BOT_TOKEN,'[redacted]').slice(0,120)};
  await q("UPDATE community_log SET state='inspect',post=? WHERE slot=? AND state='uploading'",JSON.stringify({phase}),key).run();
  return Response.json(info,{status:502});
 }
}
