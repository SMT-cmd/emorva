import {welcomeTelegram} from "../_lib/telegram-channel-welcome.js";
const query=(e,s,...args)=>e.DB.prepare(s).bind(...args);
export async function onRequestPost({request,env:e}){
 const deny=()=>new Response(null,{status:403});
 const hash=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join('');
 if(Date.now()>Date.parse('2026-12-31T12:30:00+01:00')||await hash(new TextEncoder().encode(request.headers.get('x-attachment-35')))!=='701fdab78e8a6f497f073a9960d1595cd3c3a0965381f8b1156d1c5e58977b0f')return deny();
 if(request.headers.get('x-reconcile')==='yes')return new Response(null,{status:204});
 const bytes=await request.arrayBuffer();
 if(bytes.byteLength!==5482812||await hash(bytes)!=='1c08dc41b214a421471e1ef05ff75d60e80b61ae2237068e64dccb180063b181')return deny();
 const q=(sql,...args)=>query(e,sql,...args),key='tutorial-20261231-Crown-reply35';
 const dest=await q("SELECT chat_id FROM staged_telegram_channel_welcome WHERE key='main' AND enabled=1").first();
 if(!dest)return deny();
 const chat=await welcomeTelegram(e,'getChat',{chat_id:dest.chat_id});
 const me=await welcomeTelegram(e,'getMe');
 if(chat?.type!=='channel'||chat.username?.toLowerCase()!=='emorva'||String(chat.id)!==dest.chat_id||me?.username?.toLowerCase()!=='emorvabot')return deny();
 const form=new FormData();
 form.set('chat_id',dest.chat_id);
 form.set('reply_parameters',JSON.stringify({message_id:35,allow_sending_without_reply:false}));
 form.set('video',new Blob([bytes],{type:'video/mp4'}),'Emorva-Crown-Mobile.mp4');
 form.set('caption','👑 Watch how to enter Emorva Crown, frame your portrait and share your voting link after approval.\n\n<a href="https://t.me/Emorva/35">Follow the step-by-step guide</a>');
 form.set('parse_mode','HTML');
 form.set('supports_streaming','true');
 form.set('reply_markup',JSON.stringify({inline_keyboard:[[{text:'Enter Crown free',url:'https://emorva.afrinethub.com.ng/crown'}]]}));
 const wire=new Response(form);
 const body=await wire.arrayBuffer();
 const claim=await q("INSERT OR IGNORE INTO community_log(slot,at,state) SELECT ?,unixepoch(),'uploading' WHERE EXISTS(SELECT 1 FROM community_log WHERE slot='tutorial-20261231-Crown' AND state='sent' AND mid=35) AND EXISTS(SELECT 1 FROM community_controls WHERE id=1 AND paused=0)",key).run();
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
  await q("UPDATE community_log SET state=?,mid=?,at=unixepoch(),post=? WHERE slot=?",reply===35?'sent':'check',m.message_id,JSON.stringify({reply:reply??null,duration:m.video.duration}),key).run();
  return Response.json({mid:m.message_id,reply:reply??null,duration:m.video.duration});
 }catch(err){
  const info={phase};
  await q("UPDATE community_log SET state='inspect',post=? WHERE slot=? AND state='uploading'",JSON.stringify({phase}),key).run();
  return Response.json(info,{status:502});
 }
}
