import {welcomeTelegram as tg} from "./telegram-channel-welcome.js";
import {programme,screen} from "./community-plan.js";
import {fylSignup,partnerConfigured,removePartnerCard} from "./community-partner.js";
export const base="https://emorva.afrinethub.com.ng", bot="https://t.me/EmorvaBot?start=", channel="@Emorva";
export const query=(e,s,...args)=>e.DB.prepare(s).bind(...args);
export const topics={serious:"A relationship",casual:"Casual dating",friends:"Friendship",marriage:"Marriage",activity:"A shared hobby",night:"Anonymous Nights"};
export const account="m.status='active' AND m.adult_assurance_status='passed' AND m.telegram_user_id=c.tg";
const note=["I'd love to get to know you.","We seem to want the same thing.","Let's start with a conversation.","A secret admirer · Your words made me smile.","A secret admirer · I’d love to know your story."];
const key=(text,id)=>({text,callback_data:"cr:"+id}),link=(text,url)=>({text,url});
export const say=(env,chat_id,text,...rows)=>tg(env,"sendMessage",{chat_id,text,protect_content:true,link_preview_options:{is_disabled:true},...(rows.length?{reply_markup:{inline_keyboard:rows}}:{})});
export const notify=async(...args)=>{try{await say(...args);return true}catch{return false}};
export const reviewer=e=>query(e,"SELECT chat,founder_id FROM age_alert_destinations d JOIN staged_founder_roles f ON f.member_id=d.founder_id WHERE confirmed IS NOT NULL AND chat IS NOT NULL LIMIT 1").first();
export const cardText=c=>(c.kind==="night"?"🌙 Anonymous Nights":c.kind==="spotlight"?"📸 Singles Spotlight · "+topics[c.topic]:"💌 "+topics[c.topic])+" · "+c.id.slice(0,6)+"\n\n"+c.body;
const user=(e,id)=>query(e,"SELECT id FROM members WHERE telegram_user_id=? AND status='active' AND adult_assurance_status='passed'",id).first();
const pair=" FROM community_replies r JOIN community_cards c ON c.id=r.card JOIN members m ON m.id=c.owner JOIN members u ON u.id=r.sender WHERE "+account+" AND u.status='active' AND u.adult_assurance_status='passed' AND u.telegram_user_id=r.tg AND c.state='live' AND c.expires>unixepoch() AND NOT EXISTS(SELECT 1 FROM member_block_pairs WHERE member_a=c.owner AND member_b=r.sender)";
export const mutual=(e,id,viewer)=>query(e,"SELECT c.owner,c.topic,r.sender,c.tg"+pair+" AND r.id=? AND r.sender=? AND r.state='mutual'",id,viewer).first();
export async function moderate(e,id,action,founder){
 const states={approve:"queued",decline:"declined",hide:"removed"};
 if(!Object.hasOwn(states,action))return false;
 if(action==="approve"&&!await query(e,"SELECT 1 FROM community_cards c WHERE id=? AND (kind<>'spotlight' OR EXISTS(SELECT 1 FROM community_spotlight WHERE card=c.id AND consent IS NOT NULL))",id).first())return false;
 const c=await query(e,"UPDATE community_cards SET state=?,reviewed=unixepoch(),reviewer=? WHERE id=? AND state IN ("+(action==="hide"?"'queued','live','sending'":"'review'")+") AND expires>unixepoch() RETURNING *",states[action],founder,id).first();
 if(!c)return false;
 if(action==="hide")await remove(e,c);
 await notify(e,c.tg,action==="approve"?"Approved 💜 You’re in the queue for the next available "+(c.kind==="night"?"Anonymous Nights":c.kind==="spotlight"?"Saturday Spotlight":"4 PM")+" session. Use /requests to check or withdraw.":action==="decline"?"We couldn't publish your note. Try a new version without names, contact details or identifying clues.":"Your post has been closed.");
 return true;
}
export async function remove(e,c){
 await removePartnerCard(e,c.id);
 if(!c.mid)return;
 try{await tg(e,"deleteMessage",{chat_id:channel,message_id:c.mid})}
 catch{if(c.kind==="spotlight")return;try{await tg(e,"editMessageText",{chat_id:channel,message_id:c.mid,text:"This post has closed."})}catch{return}}
 await query(e,"UPDATE community_cards SET removed=1 WHERE id=?",c.id).run();
}
export async function community(e,d){
 const cb=d.callback_query,msg=cb?.message||d.message,from=cb?.from||msg?.from;
 if(msg?.chat?.type!=="private"||!from||from.is_bot||msg.chat.id!==from.id||msg.forward_origin||msg.via_bot)return false;
 const chat=String(from.id),raw=msg.text?.trim()||"";
 if(cb&&!cb.data?.startsWith("cr:"))return false;
 const command=cb?cb.data.slice(3):raw.match(/^\/(?:start )?((?:fyl_)?(?:requests?|spotlight|night|anonymous|browse|interest_[a-f0-9-]{36}|report_[a-f0-9-]{36}|cancelrequest)|reviews)$/i)?.[1]?.toLowerCase();
 const fromFyl=!cb&&command?.startsWith("fyl_");
 const cmd=fromFyl?command.slice(4):command;
 const portrait=!cb&&msg.reply_to_message?.from?.is_bot&&msg.reply_to_message.text?.startsWith("📸 Spotlight photo");
 if(!cb&&msg.reply_to_message?.from?.is_bot&&msg.reply_to_message.text?.startsWith("💌 Write your note")&&msg.photo){await say(e,chat,"Anonymous notes are text only. Your photo wasn’t submitted. Reply to the prompt with text.");return true}
 if(!cmd&&!cb&&msg.reply_to_message?.from?.is_bot&&msg.reply_to_message.text?.startsWith("📸 Spotlight photo")&&!msg.photo){await say(e,chat,"Please reply with one photo and a short caption, or use /requests to withdraw.");return true}
 if(!cmd&&!portrait&&(!raw||raw.startsWith("/")||!msg.reply_to_message?.from?.is_bot||!msg.reply_to_message.text?.startsWith("💌 Write your note")))return false;
 const [op,id,opt]=(cmd||(portrait?"portrait":"write")).split(/[:_]/);
 if(cb)await tg(e,"answerCallbackQuery",{callback_query_id:cb.id}).catch(()=>{});
 const send=async(...args)=>{await say(e,chat,...args);return true};
 const config=await query(e,"SELECT * FROM community_controls WHERE id=1").first();
 if(!config)return false;
 if(["approve","decline","hide"].includes(op)){
  const f=await reviewer(e);
  if(f?.chat!==chat)return true;
  return send(await moderate(e,id,op,f.founder_id)?"Review saved.":"Already handled or expired.",[key("Next submission","reviews")]);
 }
 if(op==="reviews"){
  const f=await reviewer(e);
  if(f?.chat!==chat)return send("This inbox is for the review team. Use /requests to see your own notes.");
  const {results}=await query(e,"SELECT c.* FROM community_cards c JOIN members m ON m.id=c.owner WHERE "+account+" AND c.state='review' AND c.expires>unixepoch() ORDER BY c.created LIMIT 1").all();
  const c=results[0];
  const dashboard=[link("Community Studio",base+"/founder?community=1#founder-today")];
  if(!c)return send("No anonymous notes or photos are waiting for review.",dashboard);
  const buttons=[[key("Approve for queue","approve:"+c.id),key("Decline","decline:"+c.id)],dashboard];
  if(c.kind==="spotlight"){
   const file=await query(e,"SELECT photo FROM community_spotlight WHERE card=? AND consent IS NOT NULL",c.id).first();
   if(!file)return send("Photo unavailable. Review this submission in Community Studio.",dashboard);
   await tg(e,"sendPhoto",{chat_id:chat,photo:file.photo,caption:cardText(c)+"\n\nCheck for one adult, no ID, private details or bystanders.",protect_content:true,reply_markup:{inline_keyboard:buttons}});
   return true;
  }
  return send(cardText(c)+"\n\nCheck for identifying details before approval.",...buttons);
 }
 const m=await user(e,chat);
 const partner=await partnerConfigured(e);
 if(!m)return send("To take part, create or sign in to your Emorva account, complete your age check and link Telegram. Return here to continue.",[link(fromFyl?"Join through FYL Connect":"Open Emorva",fromFyl?fylSignup:base+"/app")]);
 if(fromFyl&&!partner)return send("FYL Connect’s community programme is temporarily unavailable.",[link("Open your FYL invitation",fylSignup)]);
 const cards=(await query(e,"SELECT * FROM community_cards WHERE owner=? AND tg=? AND expires>unixepoch() AND state IN ('writing','preview','review','queued','sending','live') ORDER BY created DESC",m.id,chat).all()).results;
 const kind=["spotlight","feature","portrait"].includes(op)?"spotlight":op==="night"||op==="topic"&&id==="night"?"night":"request";
 const own=op==="write"||op==="portrait"?cards.find(c=>msg.reply_to_message?.text?.endsWith(c.id.slice(0,8))):
   ["submit","submitboth","resume","featurepreview","publishphoto","publishphotoboth"].includes(op)?cards.find(c=>c.id===id):cards.find(c=>c.kind===kind);
 const title=c=>c.kind==="night"?"Night note":c.kind==="spotlight"?"Spotlight":"Request";
 const withdraw=c=>[key("Withdraw","withdraw:"+c.id)];
 const submitButtons=(c,photo=false)=>[[key(photo?"Submit photo · Emorva only":"Agree & submit · Emorva only",(photo?"publishphoto:":"submit:")+c.id)],...(partner?[[key("Agree & submit · Emorva + FYL Connect",(photo?"publishphotoboth:":"submitboth:")+c.id)]]:[]),withdraw(c)];
 const audience=partner?"Choose to publish on Emorva only or both @Emorva and FYL Connect. ":"Publication is on @Emorva only. ";
 const both=op==="submitboth"||op==="publishphotoboth";
 if(both&&!partner)return send("Publishing to both communities is temporarily unavailable. You may choose Emorva only or wait.");
 const crossConsent=(c)=>query(e,`INSERT OR IGNORE INTO community_partner_consent(card,agent_id,chat_id,consent_at) SELECT id,?,?,unixepoch() FROM community_cards WHERE id=? AND state='review' AND changes()=1`,partner.agent_id,partner.chat_id,c.id);
 if(op==="cancelrequest"&&cards.length>1)return send("Which note would you like to withdraw?",...cards.map(c=>[key(title(c),"withdraw:"+c.id)]));
 if(op==="withdraw"||op==="cancelrequest"){
  const c=await query(e,"UPDATE community_cards SET state='withdrawn' WHERE id=? AND owner=? AND tg=? AND state IN ('writing','preview','review','queued','sending','live') RETURNING *",id||cards[0]?.id||"",m.id,chat).first();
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
  const list=await query(e,"SELECT c.* FROM community_cards c JOIN members m ON m.id=c.owner WHERE "+account+" AND c.kind IN ('request','spotlight') AND c.state='live' AND c.expires>unixepoch() AND c.owner<>? AND NOT EXISTS(SELECT 1 FROM member_block_pairs WHERE member_a=c.owner AND member_b=?) ORDER BY c.created DESC LIMIT 5",m.id,m.id).all();
  return send(list.results.length?"💌 Open requests":"No open requests yet. Be the first to write one.",...list.results.map(c=>[key(topics[c.topic]+" · "+c.body.slice(0,32),"interest:"+c.id)]),[key("Make a request","request")]);
 }
 if(op==="interest"||op==="respond"){
  const c=await query(e,"SELECT c.* FROM community_cards c JOIN members m ON m.id=c.owner WHERE "+account+" AND c.id=? AND c.owner<>? AND c.kind IN ('request','spotlight') AND c.state='live' AND c.expires>unixepoch() AND NOT EXISTS(SELECT 1 FROM member_block_pairs WHERE member_a=c.owner AND member_b=?)",id,m.id,m.id).first();
  if(!c)return send("This request isn’t available.");
  if(op==="interest")return send(cardText(c)+"\n\nChoose a private reply. Your profile stays hidden at this step.",...note.slice(0,config.weekly&&now.day===3?5:3).map((n,i)=>[key(n,"respond:"+id+":"+i)]),[key("Report","report:"+id)]);
  if(!/^[012]$/.test(opt)&&!(config.weekly&&now.day===3&&/^[34]$/.test(opt)))return true;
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
 if(op==="resume"&&own?.state==="writing")return prompt(own.id,own.topic,own.kind);
 if(["portrait","featurepreview","publishphoto","publishphotoboth"].includes(op)){
  if(!config.weekly||own?.kind!=="spotlight")return send("Check /requests to open your Spotlight draft.");
  if(op==="portrait"&&own.state==="writing"){
   const photo=msg.photo?.at(-1)?.file_id,body=screen(msg.caption);
   if(!photo||!body||msg.media_group_id)return send("Reply to the Spotlight prompt with one photo and a short caption of 12–280 characters. Leave out contact details.");
   await e.DB.batch([
    query(e,"INSERT OR IGNORE INTO community_spotlight(card,photo) SELECT id,? FROM community_cards WHERE id=? AND state='writing'",photo,own.id),
    query(e,"UPDATE community_cards SET state='preview',body=? WHERE id=? AND state='writing'",body,own.id)
   ]);
  }
  const draft=await query(e,"SELECT c.*,s.photo FROM community_cards c JOIN community_spotlight s ON s.card=c.id WHERE c.id=? AND c.state='preview' AND c.expires>unixepoch()",own.id).first();
  if(!draft)return send("This draft has closed. Check /requests.");
  if(!["publishphoto","publishphotoboth"].includes(op)){
   await tg(e,"sendPhoto",{chat_id:chat,photo:draft.photo,protect_content:true,caption:cardText(draft)+"\n\nYour face can identify you. Confirm this is your own photo and you agree to team review and public posting for up to 24 hours. "+audience+"People may save copies. Withdraw via /requests.",reply_markup:{inline_keyboard:submitButtons(own,true)}});
   return true;
  }
  const f=await reviewer(e);
  if(!f)return send("Review is temporarily unavailable. Your photo has not been submitted.");
  const updates=await e.DB.batch([
   query(e,"UPDATE community_spotlight SET consent=unixepoch() WHERE card=? AND consent IS NULL",own.id),
   query(e,"UPDATE community_cards SET state='review',expires=unixepoch()+691200 WHERE id=? AND state='preview' AND expires>unixepoch()",own.id),
   ...(both?[crossConsent(own)]:[])
  ]);
  if(!updates[1].meta.changes)return send("Check /requests for your latest status.");
  try{await tg(e,"sendPhoto",{chat_id:f.chat,photo:draft.photo,caption:cardText(draft)+"\n\nConfirm one adult, no ID, private details or bystanders.",protect_content:true,reply_markup:{inline_keyboard:[[key("Approve for Saturday","approve:"+own.id),key("Decline","decline:"+own.id)]]}})}
  catch{await e.DB.batch([query(e,"UPDATE community_cards SET state='preview' WHERE id=? AND state='review'",own.id),...(both?[query(e,"DELETE FROM community_partner_consent WHERE card=?",own.id)]:[])]);return send("Review delivery failed. Try again from /requests.",withdraw(own))}
  return send("Submitted for Saturday review. You can withdraw at any time.",withdraw(own));
 }
 if(op==="requests"){
  const rows=[];
  if((await reviewer(e))?.chat===chat)rows.push([key("Review submissions","reviews")]);
  for(const c of cards){
   if(c.state==="preview"&&c.kind==="spotlight")rows.push([key("Check photo & consent","featurepreview:"+c.id)]);
   else if(c.state==="preview")rows.push(...submitButtons(c).slice(0,-1));
   if(c.state==="writing")rows.push([key("Continue writing · "+title(c),"resume:"+c.id)]);
   rows.push([key("Withdraw · "+title(c),"withdraw:"+c.id)]);
  }
  if(!own)rows.push([key("Make a request","request")]);
  if(config.weekly&&!cards.some(c=>c.kind==="spotlight"))rows.push([key("Saturday Spotlight","spotlight")]);
  if(config.night&&!cards.some(c=>c.kind==="night"))rows.push([key("Anonymous Nights","night")]);
  rows.push([key("Browse requests","browse"),key("My replies","inbox")]);
  return send(cards.length?cards.map(c=>cardText(c)+"\n"+(c.kind==="spotlight"&&c.state==="preview"?"Photo preview · Public if approved":({writing:"Draft",preview:"Preview · Our team reviews your note. If approved, this text appears publicly without your name for up to 24 hours. "+audience+"Readers may recognise details or take screenshots.",review:"Awaiting review",queued:"Approved · waiting for a time slot",sending:"Checking delivery",live:"Published"})[c.state])).join("\n\n"):"💌 Who would you love to meet?",...rows);
 }
 if(op==="resume"||["submit","submitboth"].includes(op)&&own?.state!=="preview")return send("That draft has closed. Check /requests for your latest notes.");
 if(["submit","submitboth"].includes(op)&&own?.kind==="spotlight")return send("Use the photo consent button in /requests.");
 if(["submit","submitboth"].includes(op)&&own?.id===id&&own.state==="preview"){
  if(own.kind==="night"&&(!config.night||now.minute<1290||now.minute>=1360))return send("Tonight’s submissions have closed.",withdraw(own));
  const statement=query(e,"UPDATE community_cards SET state='review',expires=(CASE WHEN kind='night' THEN unixepoch(date('now','+1 hour')||' 22:00:00') ELSE unixepoch()+172800 END) WHERE id=? AND state='preview' AND expires>unixepoch()",id);
  const r=both?(await e.DB.batch([statement,crossConsent(own)]))[0]:await statement.run();
  if(!r.meta.changes)return send("Preview expired.");
  const f=await reviewer(e);
  if(f)await notify(e,f.chat,cardText(own)+"\n\nCheck for identifying details before approving.",[key("Approve for queue","approve:"+id),key("Decline","decline:"+id)]);
  return send("Sent for review. Approved notes wait for the next available session.",withdraw(own));
 }
 if(op==="write"){
  if(!own||own.kind==="spotlight"||own.state!=="writing"||!msg.reply_to_message.text.endsWith(own.id.slice(0,8)))return send("Start a fresh request with /requests.");
  const body=screen(raw);
  if(!body)return send("Use 12–280 characters. Leave out numbers, links, addresses and contact details. Reply to the original prompt to retry.");
  const r=await query(e,"UPDATE community_cards SET body=?,state='preview' WHERE id=? AND state='writing' AND expires>unixepoch()",body,own.id).run();
  if(!r.meta.changes)return send("Please start again with /requests.");
  return send(cardText({...own,body})+"\n\nOur team reviews your note. If approved, this exact text will appear publicly for up to 24 hours without your name. "+audience+"Readers may recognise details or take screenshots.",...submitButtons(own));
 }
 if(own)return send("You already have a note in progress. Use /requests to check it.",withdraw(own));
 if(op==="request"||op==="anonymous")return send("What would you like to find? Your name stays off the channel. Our team can trace submissions for safety.",...Object.entries(topics).slice(0,-1).map(([k,v])=>[key(v,"topic:"+k)]));
 if(kind==="spotlight"&&!config.weekly)return send("Spotlight is paused.");
 if(op==="spotlight")return send("📸 Saturday Spotlight · Share your own portrait and a short introduction publicly on @Emorva. Choose what you’re looking for.",...Object.entries(topics).slice(0,-1).map(([k,v])=>[key(v,"feature:"+k)]));
 if(!["topic","night","feature"].includes(op))return send("Use /requests to begin.");
 const topic=op==="night"?"night":id;
 if(!Object.hasOwn(topics,topic)||topic==="night"&&op!=="night")return send("Use /requests to begin.");
 if(topic==="night"&&(!config.night||now.minute<1290||now.minute>=1360))return send("Anonymous Nights opens at 9:30 PM WAT when scheduled.");
 const uid=crypto.randomUUID();
 const r=await query(e,"INSERT OR IGNORE INTO community_cards(id,owner,tg,kind,topic,state,created,expires) SELECT ?,?,?,?,?,'writing',unixepoch(),unixepoch()+1800 WHERE NOT EXISTS(SELECT 1 FROM community_cards WHERE owner=? AND created>unixepoch()-86400 GROUP BY owner HAVING count(*)>=8)",uid,m.id,chat,kind,topic,m.id).run();
 if(!r.meta.changes)return send("Please check /requests before starting another note.");
 return prompt(uid,topic,kind);
 async function prompt(uid,topic,mode){
 if(mode==="spotlight"){
 await tg(e,"sendMessage",{chat_id:chat,text:"📸 Spotlight photo · "+topics[topic]+"\n\nReply with one photo of yourself and a short caption. No IDs, contact details or other people. You’ll preview it before agreeing to publication.\n\nRef "+uid.slice(0,8),reply_markup:{force_reply:true},protect_content:true});return true;
 }
 await tg(e,"sendMessage",{chat_id:chat,text:"💌 Write your note · "+topics[topic]+"\n\nReply here in your own words. No names, phone numbers, addresses or links. Our team reviews each note. Use /cancelrequest to stop.\n\nRef "+uid.slice(0,8),reply_markup:{force_reply:true,input_field_placeholder:"Write a short note…"},protect_content:true});
 return true;
}
}
