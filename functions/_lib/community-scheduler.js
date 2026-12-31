import {schedule,programme,screen} from "./community-plan.js";
import {query,account,bot,base,cardText,channel,remove,notify,reviewer} from "./community.js";
import {welcomeTelegram as tg} from "./telegram-channel-welcome.js";
import {onRequestGet as gallery,drainCrown} from "../api/crown.js";
export const controls=e=>query(e,"SELECT * FROM community_controls WHERE id=1").first();
const url=(text,path)=>({text,url:bot+path});
const make=url("💌 Make a request","request");
const browse=url("Browse requests","browse");
const post=(text,...rows)=>["sendMessage",{text,link_preview_options:{is_disabled:true},...(rows.length?{reply_markup:{inline_keyboard:rows}}:{})}];
export async function tick(e,now=Date.now()){
 const db=e.DB,q=(sql,...args)=>query(e,sql,...args);
 await db.batch([
 q("UPDATE community_cards AS c SET state='expired' WHERE state IN ('live','sending','queued','review','preview','writing') AND (expires<=unixepoch() OR NOT EXISTS(SELECT 1 FROM members m WHERE m.id=c.owner AND "+account+"))"),
 q("DELETE FROM community_cards WHERE expires<unixepoch()-604800 AND (mid IS NULL OR removed=1)"),
 q("DELETE FROM community_spotlight WHERE card IN (SELECT id FROM community_cards WHERE state IN ('declined','expired','withdrawn','removed'))"),
 q("DELETE FROM community_flow_counts WHERE day<date('now','+1 hour','-6 days')"),
 q("DELETE FROM community_log WHERE at<unixepoch()-7776000")]);
 for(const c of (await q("SELECT * FROM community_cards WHERE mid IS NOT NULL AND removed=0 AND state IN ('expired','withdrawn','removed') LIMIT 4").all()).results)await remove(e,c);
 const settings=await controls(e),slot=schedule(now,settings);
 if(!slot||await q("SELECT 1 FROM community_log WHERE slot=?",slot.key).first())return;
 let payload,c,attempted=false;
 switch(slot.type){
 case "invite":{
 const today=programme(now);
 payload=post("💌 "+today.invite+"\n\nWrite a short note privately. We’ll review it and share approved requests from 4 PM, without your name. Replies come to you in private.\n\nVerified members · 18+ · WAT",[make],[browse],...(settings.weekly&&slot.day===5?[[url("Join Saturday Spotlight","spotlight")]]:[]));break}
 case "weekly":
 payload=["sendPoll",{question:slot.title+" · "+slot.prompt,options:programme(now).options.map(text=>({text})),is_anonymous:true,open_period:300}];
 break;
 case "contestant":
 if(!await q("SELECT 1 FROM community_crown WHERE state='queued'").first())return;
 break;
 case "crown":{
 const r=await gallery({env:e,request:new Request(base+"/api/crown")});
 if(!r.ok)return;
 const b=await r.json();
 if(!b.liveCheckout||!b.entries?.length||b.sandbox||!b.entries.every(x=>Number.isSafeInteger(x.votes)))return;
 const total=b.entries.reduce((sum,x)=>sum+x.votes,0);
 if(!total||await q("SELECT 1 FROM community_log WHERE post=? AND state='sent'","votes:"+b.round+":"+total).first())return;
 slot.metric="votes:"+b.round+":"+total;
 payload=post("👑 Emorva Crown\n\n"+total+" confirmed votes so far. See how your favourite is doing.",[{text:"View standings",url:base+"/crown#leaderboard"}]);break}
 case "open":payload=post("🌙 Anonymous Nights\n\n"+programme(now).night+"\n\nWrite to us privately. We’ll share selected notes without names until 11 PM. 18+ · WAT",[url("Write a note","night")]);break;
 case "close":if(!await q("SELECT 1 FROM community_log WHERE slot=? AND state='sent'",slot.date+":open:0").first())return;
 payload=post("🌙 Goodnight, Emorva. Thank you for trusting us with your stories. 💜");break;
 default:{
 if(slot.type==="night"&&!await q("SELECT 1 FROM community_log WHERE slot=? AND state='sent'",slot.date+":open:0").first())return;
 const cutoff=slot.type==="request"?Date.parse(slot.date+"T15:30:00+01:00")/1000:Math.floor(now/1000);
 c=await q("SELECT c.* FROM community_cards c JOIN members m ON m.id=c.owner WHERE "+account+" AND c.kind=? AND c.state='queued' AND c.reviewed<=? AND c.expires>unixepoch() ORDER BY c.reviewed,c.id LIMIT 1",slot.type,cutoff).first();
 if(!c||!screen(c.body))return;
 payload=post(cardText(c),...(slot.type!=="night"?[[url(slot.day===3&&settings.weekly?"💜 Send a secret admirer note":"💜 I’m interested","interest_"+c.id)],[make]]:[]),[url("Report","report_"+c.id)]);
 if(c.kind==="spotlight"){
 const media=await q("SELECT photo FROM community_spotlight WHERE card=? AND consent IS NOT NULL",c.id).first();
 if(!media)return;
 payload=["sendPhoto",{photo:media.photo,caption:cardText(c),reply_markup:payload[1].reply_markup}];
 }
 }}
 if(schedule(Date.now(),await controls(e))?.key!==slot.key)return;
 const claim=await q("INSERT OR IGNORE INTO community_log(slot,at,state,post) SELECT ?,unixepoch(),'sending',? WHERE NOT EXISTS(SELECT 1 FROM community_log WHERE slot<>'heartbeat' AND at>unixepoch()-240) AND EXISTS(SELECT 1 FROM community_controls WHERE paused=0)",slot.key,c?.id||slot.metric||null).run();
 if(!claim.meta.changes)return;
 try{
 if(slot.type==="contestant"){
 const result=await drainCrown(e,now,slot.key);
 await q("UPDATE community_log SET state=? WHERE slot=?",result,slot.key).run();return;
 }
 if(c&&!(await q("UPDATE community_cards SET state='sending' WHERE id=? AND state='queued' AND expires>unixepoch()",c.id).run()).meta.changes)throw Error();
 const dest=await q("SELECT chat_id FROM staged_telegram_channel_welcome WHERE key='main' AND enabled=1").first();
 if(!dest||!/^-[0-9]+$/.test(dest.chat_id))throw Error();
 const chat=await tg(e,"getChat",{chat_id:dest.chat_id});
 if(chat?.type!=="channel"||chat.username?.toLowerCase()!=="emorva"||String(chat.id)!==dest.chat_id)throw Error();
 if(schedule(Date.now(),await controls(e))?.key!==slot.key)throw Error();
 if(c&&!await q("SELECT 1 FROM community_cards c JOIN members m ON m.id=c.owner WHERE "+account+" AND c.id=? AND c.state='sending'",c.id).first())throw Error();
 attempted=true;
 const r=await tg(e,payload[0],{chat_id:dest.chat_id,protect_content:true,...payload[1]});
 if(r?.chat?.username?.toLowerCase()!=="emorva"||!r.message_id)throw Error();
 if(c){
 const changed=await q("UPDATE community_cards SET mid=?,expires=unixepoch()+86400,state=CASE WHEN state='sending' THEN 'live' ELSE state END WHERE id=? RETURNING *",r.message_id,c.id).first();
 if(changed.state!=="live")await remove(e,changed);
 else await notify(e,c.tg,"Your note is live for up to 24 hours. Use /requests to check it or withdraw.",[{text:"View post",url:"https://t.me/Emorva/"+r.message_id}]);
 }
 await q("UPDATE community_log SET state='sent',mid=? WHERE slot=?",r.message_id,slot.key).run();
 }catch{
 if(c&&!attempted)await q("UPDATE community_cards SET state='queued' WHERE id=? AND state='sending'",c.id).run();
 await q("UPDATE community_log SET state='check' WHERE slot=?",slot.key).run();
 const f=await reviewer(e);if(f)await notify(e,f.chat,"Check channel delivery for "+slot.key+". No automatic repost.");
 }
}
