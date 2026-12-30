import {welcomeTelegram as tg} from "./telegram-channel-welcome.js";
import {programme,screen} from "./community-plan.js";
export const base="https://emorva.afrinethub.com.ng", bot="https://t.me/EmorvaBot?start=", channel="@Emorva";
export const query=(e,s,...args)=>e.DB.prepare(s).bind(...args);
export const topics={serious:"A relationship",casual:"Casual dating",friends:"Friendship",marriage:"Marriage",activity:"A shared hobby",night:"Anonymous Nights"};
export const account="m.status='active' AND m.adult_assurance_status='passed' AND m.telegram_user_id=c.tg";
const note=["I'd love to get to know you.","We seem to want the same thing.","Let's start with a conversation."];
const key=(text,id)=>({text,callback_data:"cr:"+id}),link=(text,url)=>({text,url});
export const say=(env,chat_id,text,...rows)=>tg(env,"sendMessage",{chat_id,text,protect_content:true,link_preview_options:{is_disabled:true},...(rows.length?{reply_markup:{inline_keyboard:rows}}:{})});
export const notify=async(...args)=>{try{await say(...args);return true}catch{return false}};
export const reviewer=e=>query(e,"SELECT chat,founder_id FROM age_alert_destinations d JOIN staged_founder_roles f ON f.member_id=d.founder_id WHERE confirmed IS NOT NULL AND chat IS NOT NULL LIMIT 1").first();
export const cardText=c=>(c.kind==="night"?"🌙 Anonymous Nights":"💌 "+topics[c.topic])+" · "+c.id.slice(0,6)+"\n\n"+c.body;
const user=(e,id)=>query(e,"SELECT id FROM members WHERE telegram_user_id=? AND status='active' AND adult_assurance_status='passed'",id).first();
const pair=" FROM community_replies r JOIN community_cards c ON c.id=r.card JOIN members m ON m.id=c.owner JOIN members u ON u.id=r.sender WHERE "+account+" AND u.status='active' AND u.adult_assurance_status='passed' AND u.telegram_user_id=r.tg AND c.state='live' AND c.expires>unixepoch() AND NOT EXISTS(SELECT 1 FROM member_block_pairs WHERE member_a=c.owner AND member_b=r.sender)";
export const mutual=(e,id,viewer)=>query(e,"SELECT c.owner,c.topic,r.sender,c.tg"+pair+" AND r.id=? AND r.sender=? AND r.state='mutual'",id,viewer).first();
export async function moderate(e,id,action,founder){
 const states={approve:"queued",decline:"declined",hide:"removed"};
 if(!Object.hasOwn(states,action))return false;
 const c=await query(e,"UPDATE community_cards SET state=?,reviewed=unixepoch(),reviewer=? WHERE id=? AND state IN ("+(action==="hide"?"'queued','live','sending'":"'review'")+") AND expires>unixepoch() RETURNING *",states[action],founder,id).first();
 if(!c)return false;
 if(action==="hide")await remove(e,c);
 await notify(e,c.tg,action==="approve"?"Approved 💜 You’re in the queue for the next available "+(c.kind==="night"?"Anonymous Nights":"4 PM")+" session. Use /requests to check or withdraw.":action==="decline"?"We couldn't publish your note. Try a new version without names, contact details or identifying clues.":"Your post has been closed.");
 return true;
}
export async function remove(e,c){
 if(!c.mid)return;
 try{await tg(e,"deleteMessage",{chat_id:channel,message_id:c.mid})}
 catch{try{await tg(e,"editMessageText",{chat_id:channel,message_id:c.mid,text:"This post has closed."})}catch{return}}
 await query(e,"UPDATE community_cards SET removed=1 WHERE id=?",c.id).run();
}
export async function community(e,d){
 const cb=d.callback_query,msg=cb?.message||d.message,from=cb?.from||msg?.from;
 if(msg?.chat?.type!=="private"||!from||from.is_bot||msg.chat.id!==from.id||msg.forward_origin||msg.via_bot)return false;
 const chat=String(from.id),raw=msg.text?.trim()||"";
 if(cb&&!cb.data?.startsWith("cr:"))return false;
 const cmd=cb?cb.data.slice(3):raw.match(/^\/(?:start )?(requests?|night|anonymous|browse|interest_[a-f0-9-]{36}|report_[a-f0-9-]{36}|cancelrequest)$/i)?.[1]?.toLowerCase();
 if(!cmd&&(!raw||raw.startsWith("/")||!msg.reply_to_message?.from?.is_bot||!msg.reply_to_message.text?.startsWith("💌 Write your note")))return false;
 const [op,id,opt]=(cmd||"write").split(/[:_]/);
 if(cb)await tg(e,"answerCallbackQuery",{callback_query_id:cb.id}).catch(()=>{});
 const send=async(...args)=>{await say(e,chat,...args);return true};
 const config=await query(e,"SELECT * FROM community_controls WHERE id=1").first();
 if(!config)return false;
 if(["approve","decline","hide"].includes(op)){
  const f=await reviewer(e);
  if(f?.chat!==chat)return true;
  return send(await moderate(e,id,op,f.founder_id)?"Review saved.":"Already handled or expired.");
 }
 const m=await user(e,chat);
 if(!m)return send("To take part, complete your age check and link Telegram to Emorva. If you’ve already submitted your photos, check your review status.",[link("Open Emorva",base+"/app")]);
 const own=await query(e,"SELECT * FROM community_cards WHERE owner=? AND tg=? AND state IN ('writing','preview','review','queued','sending','live') ORDER BY created DESC",m.id,chat).first();
 const withdraw=c=>[key("Withdraw","withdraw:"+c.id)];
 if(op==="withdraw"||op==="cancelrequest"){
  const c=await query(e,"UPDATE community_cards SET state='withdrawn' WHERE id=? AND owner=? AND tg=? AND state IN ('writing','preview','review','queued','sending','live') RETURNING *",id||own?.id||"",m.id,chat).first();
  if(c)await remove(e,c);
  return send(c?"Your note is closed. No new responses will be accepted.":"No active note found.");
 }
 if(op==="report"){
  const r=await query(e,"INSERT OR IGNORE INTO community_reports SELECT id,?,unixepoch() FROM community_cards WHERE id=? AND state='live'",m.id,id).run();
  const f=await reviewer(e);
  if(r.meta.changes&&f)await notify(e,f.chat,"Reported post · "+id.slice(0,6),[key("Remove","hide:"+id)]);
  return send("Thank you. Our team can review this post.");
 }
 if(config.paused)return send("Submissions are paused. Please check back later.");
 const now=programme(Date.now());
 if(op==="browse"){
  const list=await query(e,"SELECT c.* FROM community_cards c JOIN members m ON m.id=c.owner WHERE "+account+" AND c.kind='request' AND c.state='live' AND c.expires>unixepoch() AND c.owner<>? AND NOT EXISTS(SELECT 1 FROM member_block_pairs WHERE member_a=c.owner AND member_b=?) ORDER BY c.created DESC LIMIT 5",m.id,m.id).all();
  return send(list.results.length?"💌 Open requests":"No open requests yet. Be the first to write one.",...list.results.map(c=>[key(topics[c.topic]+" · "+c.body.slice(0,32),"interest:"+c.id)]),[key("Make a request","request")]);
 }
 if(op==="interest"||op==="respond"){
  const c=await query(e,"SELECT c.* FROM community_cards c JOIN members m ON m.id=c.owner WHERE "+account+" AND c.id=? AND c.owner<>? AND c.kind='request' AND c.state='live' AND c.expires>unixepoch() AND NOT EXISTS(SELECT 1 FROM member_block_pairs WHERE member_a=c.owner AND member_b=?)",id,m.id,m.id).first();
  if(!c)return send("This request isn’t available.");
  if(op==="interest")return send(cardText(c)+"\n\nChoose a private reply. Your profile stays hidden at this step.",...note.map((n,i)=>[key(n,"respond:"+id+":"+i)]),[key("Report","report:"+id)]);
  if(!/^[012]$/.test(opt))return true;
  const rid=crypto.randomUUID();
  const r=await query(e,"INSERT OR IGNORE INTO community_replies SELECT ?,?,?,?,?, 'pending',unixepoch() WHERE (SELECT count(*) FROM community_replies WHERE sender=? AND created>unixepoch()-86400)<5",rid,id,m.id,chat,note[opt],m.id).run();
  if(!r.meta.changes)return send("Already replied or daily limit reached.");
  const ok=await notify(e,c.tg,"💜 Someone is interested · "+id.slice(0,6)+"\n\n"+note[opt]+"\n\nIf you agree, they can see your Discover profile on Emorva while you’re available. No contact details are sent.",[key("Share my Discover profile","accept:"+rid)],[key("Pass","pass:"+rid),key("Block","block:"+rid)]);
  return send(ok?"Your private reply is on its way.":"Your reply is saved in their inbox.");
 }
 if(["accept","pass","block"].includes(op)){
  const r=await query(e,"SELECT r.*,c.topic"+pair+" AND r.id=? AND c.owner=? AND r.state='pending'",id,m.id).first();
  if(!r)return send("This reply has closed.");
  if(op==="block")await query(e,"INSERT OR IGNORE INTO member_blocks(blocker_id,blocked_id) VALUES(?,?)",m.id,r.sender).run();
  if(op==="accept"&&!await query(e,"SELECT 1 FROM member_profiles p JOIN member_intents i USING(member_id) JOIN member_free_availability a USING(member_id) WHERE p.member_id=? AND p.visibility='discovery' AND p.permits_invites=1 AND i.intent_id=? AND i.enabled=1 AND a.ends_at>unixepoch()",m.id,r.topic).first())return send("To share your profile, choose "+topics[r.topic]+", enable Discover and turn on availability. Then return here to accept.",[link("Open profile",base+"/app?view=profile")]);
  const change=await query(e,"UPDATE community_replies SET state=? WHERE id=? AND state='pending'",op==="accept"?"mutual":op,id).run();
  if(change.meta.changes&&op==="accept")await notify(e,r.tg,"💜 It’s mutual. Review the introduction on Emorva while their request is open.",[link("Continue on Emorva",base+"/app?view=discover&mutual="+id)]);
  return send(op==="accept"?"You’ve agreed to share your Discover profile. Watch for their introduction in Emorva.":"Reply closed.");
 }
 if(op==="inbox"){
  const matches=await query(e,"SELECT r.id,c.topic"+pair+" AND r.sender=? AND r.state='mutual' LIMIT 5",m.id).all();
  const rows=await query(e,"SELECT r.id,r.body"+pair+" AND c.owner=? AND r.state='pending' LIMIT 5",m.id).all();
  return send(rows.results.length?"Choose a reply to review before sharing your profile.":matches.results.length?"Your mutual introductions":"No pending replies.",...matches.results.map(r=>[link("Continue · "+topics[r.topic],base+"/app?view=discover&mutual="+r.id)]),...rows.results.map(r=>[key(r.body,"review:"+r.id)]));
 }
 if(op==="review"){
  const r=await query(e,"SELECT r.id,r.body"+pair+" AND c.owner=? AND r.state='pending' AND r.id=?",m.id,id).first();
  return r?send(r.body+"\nIf you agree, this person can see your Discover profile while you’re available.",[key("Share my Discover profile","accept:"+id)],[key("Pass","pass:"+id),key("Block","block:"+id)]):send("Reply closed.");
 }
 if(op==="requests"&&own?.state==="preview")return send(cardText(own)+"\n\nOur team reviews your note. If approved, this text appears publicly without your name for up to 24 hours. Readers may recognise details or take screenshots.",[key("Agree & submit for review","submit:"+own.id)],withdraw(own));
 if(op==="requests")return send(own?cardText(own)+"\nStatus: "+own.state:"💌 Who would you love to meet?",...(own?[withdraw(own)]:[[key("Make a request","request")]]),[key("Browse requests","browse"),key("My replies","inbox")],...(config.night?[[key("Anonymous Nights","night")]]:[]));
 if(op==="submit"&&own?.id===id&&own.state==="preview"){
  if(own.kind==="night"&&(!config.night||now.minute<1290||now.minute>=1360))return send("Tonight’s submissions have closed.",withdraw(own));
  const r=await query(e,"UPDATE community_cards SET state='review',expires=(CASE WHEN kind='night' THEN unixepoch(date('now','+1 hour')||' 22:00:00') ELSE unixepoch()+172800 END) WHERE id=? AND state='preview' AND expires>unixepoch()",id).run();
  if(!r.meta.changes)return send("Preview expired.");
  const f=await reviewer(e);
  if(f)await notify(e,f.chat,cardText(own)+"\n\nCheck for identifying details before approving.",[key("Approve for queue","approve:"+id),key("Decline","decline:"+id)]);
  return send("Sent for review. Approved notes wait for the next available session.",withdraw(own));
 }
 if(op==="write"){
  if(!own||own.state!=="writing"||!msg.reply_to_message.text.endsWith(own.id.slice(0,8)))return send("Start a fresh request with /requests.");
  const body=screen(raw);
  if(!body)return send("Use 12–280 characters. Leave out numbers, links, addresses and contact details. Reply to the original prompt to retry.");
  const r=await query(e,"UPDATE community_cards SET body=?,state='preview' WHERE id=? AND state='writing' AND expires>unixepoch()",body,own.id).run();
  if(!r.meta.changes)return send("Please start again with /requests.");
  return send(cardText({...own,body})+"\n\nOur team reviews your note. If approved, this exact text will appear publicly for up to 24 hours without your name. Readers may recognise details or take screenshots.",[key("Agree & submit for review","submit:"+own.id)],withdraw(own));
 }
 if(own)return send("You already have a note in progress. Use /requests to check it.",withdraw(own));
 if(op==="request"||op==="anonymous")return send("What would you like to find? Your name stays off the channel. Our team can trace submissions for safety.",...Object.entries(topics).slice(0,-1).map(([k,v])=>[key(v,"topic:"+k)]));
 const topic=op==="night"?"night":id;
 if(!Object.hasOwn(topics,topic))return send("Use /requests to begin.");
 if(topic==="night"&&(!config.night||now.minute<1290||now.minute>=1360))return send("Anonymous Nights opens at 9:30 PM WAT when scheduled.");
 const uid=crypto.randomUUID();
 const r=await query(e,"INSERT OR IGNORE INTO community_cards(id,owner,tg,kind,topic,state,created,expires) SELECT ?,?,?,?,?,'writing',unixepoch(),unixepoch()+1800 WHERE NOT EXISTS(SELECT 1 FROM community_cards WHERE owner=? AND created>unixepoch()-86400 GROUP BY owner HAVING count(*)>=8)",uid,m.id,chat,topic==="night"?"night":"request",topic,m.id).run();
 if(!r.meta.changes)return send("Please check /requests before starting another note.");
 await tg(e,"sendMessage",{chat_id:chat,text:"💌 Write your note · "+topics[topic]+"\n\nReply here in your own words. No names, phone numbers, addresses or links. Our team reviews each note. Use /cancelrequest to stop.\n\nRef "+uid.slice(0,8),reply_markup:{force_reply:true,input_field_placeholder:"Write a short note…"},protect_content:true});
 return true;
}