import {agentAssistantEnabled,eligible,verifyChat} from './telegram-agent-assistant.js';
import {welcomeTelegram} from './telegram-channel-welcome.js';
import {programme,schedule,screen} from './community-plan.js';
import {fylAnnouncementBody,loadFylCrownCandidate,loadFylMainApproved} from './crown-fyl-delivery.js';
const origin='https://emorva.afrinethub.com.ng';
export const fylSignup=origin+'/fyl-connect';
export const fylCrown=fylSignup+'/crown';
const bot='https://t.me/EmorvaBot?start=fyl_';
const q=(e,s,...a)=>e.DB.prepare(s).bind(...a);
const button=(text,url)=>({text,url});
const action=(text,op)=>button(text,bot+op);
const buttons=[[button('Join matchmaking',fylSignup)],[button('Enter Crown free / view contestants',fylCrown)]];
const sql=`SELECT p.*,a.owner_telegram_id FROM community_partner p JOIN staged_telegram_agent_assistant a ON a.agent_id=p.agent_id AND a.chat_id=p.chat_id AND a.revision=p.revision WHERE p.slug='fyl-connect' AND p.enabled=1`;
export async function partnerConfigured(e){
 if(!agentAssistantEnabled(e))return null;
 try{return await q(e,sql).first()}catch{return null}
}
async function authorized(e,p,transport){
 const agent=await eligible(e,p.owner_telegram_id);
 if(agent?.id!==p.agent_id||agent.links.match!==fylSignup||agent.links.crown!==fylCrown)return null;
 const api=(m,b)=>welcomeTelegram(e,m,b,transport);
 const chat=await verifyChat(e,agent,Number(p.chat_id),api,'group');
 if(!chat||!/(?:fyl|fly)[\s_-]*connect/i.test(chat.title||''))return null;
 return {api,chat};
}
const generic=(text,...rows)=>['sendMessage',{text,reply_markup:{inline_keyboard:rows},link_preview_options:{is_disabled:true}}];
export function partnerPayload(slot,now,main,card=null,photo=null){
 const today=programme(now);
 switch(slot.type){
 case 'guide':return generic('💜 Welcome to FYL Connect × Emorva!\n\nMake meaningful connections on your terms.\n1. Create your account through FYL → confirm your email.\n2. Add your age, location and interests → submit your headshot and ID privately.\n3. Link Telegram → add your photos → discover people when approved.\n\n👑 Emorva Crown: women aged 18+ enter free. Add your portrait and submit for review. You can view contestants and vote without creating an account.\n\n💌 Anonymous requests, weekly polls, Anonymous Nights and Saturday Spotlight are now part of this community. Our team reviews submissions; you choose where they may appear.\n18+ only. Never share ID documents in the group.',...buttons,[button('View Crown contestants / vote',fylCrown+'#leaderboard')],[action('Make an anonymous request','request')],[action('Browse requests','browse')],[action('Anonymous Nights','night'),action('Saturday Spotlight','spotlight')]);
 case 'invite':return generic('💌 '+today.invite+'\n\nWrite a short note privately. Our team reviews it; choose where it may be published. New members register through FYL Connect. 18+ · WAT',[action('Make an anonymous request','request')],[action('Browse requests','browse')],...buttons,...(slot.day===5?[[action('Saturday Spotlight','spotlight')]]:[]));
 case 'weekly':return ['sendPoll',{question:slot.title+' · '+slot.prompt,options:today.options.map(text=>({text})),is_anonymous:true,open_period:300,reply_markup:{inline_keyboard:buttons}}];
 case 'open':return generic('🌙 Anonymous Nights\n\n'+today.night+'\n\nWrite privately; approved notes may be shared in the communities you consent to. 18+ · WAT',[action('Write a note','night')],...buttons);
 case 'close':return generic('🌙 Goodnight, FYL Connect. Thank you for trusting us with your stories. 💜',...buttons);
 case 'contestant':return main.state==='posted'?generic('👑 EMORVA CROWN\nA new contestant has joined! View the official contestants and enter free if eligible. Contest terms apply.',[button('View Crown contestants / enter free',fylCrown)]):null;
 case 'crown':{const total=String(main.post||'').match(/^votes:[a-z0-9-]+:(\d+)$/)?.[1];return total?generic('👑 Emorva Crown\n\n'+total+' confirmed votes so far. See how your favourite is doing.',[button('View Crown standings',fylCrown+'#leaderboard')]):null;}
 case 'request':case 'night':case 'spotlight':{
  if(!card||!screen(card.body))return null;
  const rows=[...(card.kind==='night'?[]:[[action('💜 I’m interested','interest_'+card.id)]]),[action('Make an anonymous request','request')],[action('Report','report_'+card.id)],...buttons];
  const labels={serious:'A relationship',casual:'Casual dating',friends:'Friendship',marriage:'Marriage',activity:'A shared hobby',night:'Anonymous Nights'};
  const text=(card.kind==='night'?'🌙 Anonymous Nights':card.kind==='spotlight'?'📸 Singles Spotlight · '+labels[card.topic]:'💌 '+labels[card.topic])+' · '+card.id.slice(0,6)+'\n\n'+card.body;
  if(card.kind==='spotlight')return photo?['sendPhoto',{photo,caption:text,reply_markup:{inline_keyboard:rows}}]:null;
  return generic(text,...rows);
 }
 default:return null;
 }
}
// Remove mirror on withdrawal, moderation or expiration. Only delete the exact recorded message in its bound chat.
export async function removePartnerCard(e,card,transport){
 try{
 const rows=(await q(e,`SELECT l.agent_id,l.slot,l.mid,l.chat_id FROM community_partner_log l WHERE l.card=? AND l.state='sent' AND l.mid IS NOT NULL AND l.removed=0`,card).all()).results;
 for(const row of rows){try{await welcomeTelegram(e,'deleteMessage',{chat_id:Number(row.chat_id),message_id:row.mid},transport);await q(e,'UPDATE community_partner_log SET removed=1 WHERE agent_id=? AND slot=? AND mid=?',row.agent_id,row.slot,row.mid).run()}catch{}}
 }catch{}
}
async function pendingCrownEdit(e,p){
 try{return await q(e,`SELECT c.*,l.mid,l.chat_id FROM community_partner_crown_posts c JOIN community_partner_log l ON l.agent_id=c.agent_id AND l.slot=c.slot WHERE c.agent_id=? AND l.chat_id=? AND l.state='sent' AND l.mid IS NOT NULL AND c.edit_version>c.edit_claim ORDER BY c.edit_version LIMIT 1`,p.agent_id,p.chat_id).first()}catch{return null}
}
export async function editFylCrownPost(e,p,row,verified,now,load=loadFylCrownCandidate){
 const claim=await q(e,"UPDATE community_partner_crown_posts SET edit_claim=?,edit_status='editing' WHERE agent_id=? AND slot=? AND edit_version=? AND edit_claim<?",row.edit_version,p.agent_id,row.slot,row.edit_version,row.edit_version).run();if(!claim.meta.changes)return;
 try{
  const candidate=await load(e,row,p.chat_id,now),payload=fylAnnouncementBody(row,candidate);
  if(payload.displayState!==row.display_state){
   const result=await verified.api('editMessageText',{...payload.body,chat_id:verified.chat.id,message_id:row.mid});
   if(result?.chat?.id!==verified.chat.id||result.message_id!==row.mid)throw Error();
  }
  await q(e,"UPDATE community_partner_crown_posts SET display_state=?,edit_status='done' WHERE agent_id=? AND slot=? AND edit_claim=?",payload.displayState,p.agent_id,row.slot,row.edit_version).run();
 }catch{await q(e,"UPDATE community_partner_crown_posts SET edit_status='check',display_state='unknown' WHERE agent_id=? AND slot=? AND edit_claim=?",p.agent_id,row.slot,row.edit_version).run()}
}
export async function tickPartner(e,now=Date.now(),transport,loadCrown=loadFylCrownCandidate,loadApproved=loadFylMainApproved){
 // Cleanup even after central pause, owner disconnect or member deletion.
 const stale=(await q(e,`SELECT DISTINCT l.card FROM community_partner_log l LEFT JOIN community_cards c ON c.id=l.card LEFT JOIN members m ON m.id=c.owner WHERE l.card IS NOT NULL AND l.removed=0 AND l.state='sent' AND (c.id IS NULL OR m.id IS NULL OR c.state<>'live' OR c.expires<=unixepoch() OR m.status<>'active' OR m.adult_assurance_status<>'passed' OR m.telegram_user_id IS NOT c.tg) LIMIT 4`).all()).results;
 for(const v of stale)await removePartnerCard(e,v.card,transport);
 const p=await partnerConfigured(e);if(!p)return;
 const settings=await q(e,'SELECT * FROM community_controls WHERE id=1').first();if(!settings)return;
 if(settings.paused)return;
 let slot=schedule(now,settings);
 let main=slot?await q(e,'SELECT * FROM community_log WHERE slot=?',slot.key).first():null;
 if(main&&main.at<p.activated_at)main=null;
 let due=slot&&main&&(['sent','posted'].includes(main.state))&&!await q(e,'SELECT 1 FROM community_partner_log WHERE agent_id=? AND slot=?',p.agent_id,slot.key).first();
 let earlyEvent=null;
 // A confirmed morning/idle-clock Crown event is a durable partner job, not
 // an old timed slot. Missing or ambiguous partner receipts are never replayed.
 if(!due){try{
  const events=await q(e,`SELECT l.*,c.round,c.slug FROM community_log l JOIN community_crown_slots c ON c.slot=l.slot WHERE l.slot LIKE 'crown-now:%' AND l.state='posted' AND l.at>=? AND l.at>=? AND NOT EXISTS(SELECT 1 FROM community_partner_log v WHERE v.agent_id=? AND v.slot=l.slot) AND NOT EXISTS(SELECT 1 FROM community_partner_crown_posts v WHERE v.agent_id=? AND v.round=c.round AND v.slug=c.slug) ORDER BY l.at,l.slot LIMIT 6`,p.activated_at,Math.floor(now/1000)-86400,p.agent_id,p.agent_id).all();
  let event;for(const candidate of events.results){if(await loadApproved(e,candidate,now).catch(()=>false)){event=candidate;break}}
  if(event){slot={type:'contestant',key:event.slot};main=event;earlyEvent={round:event.round,slug:event.slug};due=true;}
 }catch{}}
 // One guide after activation, not a repeat of the earlier flyer; regular slots take priority.
 if(!due&&!await q(e,"SELECT 1 FROM community_partner_log WHERE agent_id=? AND slot='fyl-launch-guide-v1'",p.agent_id).first()){slot={type:'guide',key:'fyl-launch-guide-v1'};main={state:'sent'};due=true;}
 const edit=await pendingCrownEdit(e,p);
 if(!due&&!edit&&p.checked_at&&Math.floor(now/1000)-p.checked_at<3600)return;
 let verified;try{verified=await authorized(e,p,transport)}catch{return}
 await q(e,'UPDATE community_partner SET checked_at=?,check_state=? WHERE agent_id=? AND chat_id=? AND revision=?',Math.floor(now/1000),verified?'verified':'unavailable',p.agent_id,p.chat_id,p.revision).run();
 if(!verified)return;
 if(edit&&!due){const fresh=await partnerConfigured(e);if(fresh?.agent_id===p.agent_id&&fresh.chat_id===p.chat_id&&fresh.revision===p.revision)await editFylCrownPost(e,p,edit,verified,now,loadCrown);return;}
 if(!due)return;
 let card=null,photo=null;
 if(['request','night','spotlight'].includes(slot.type)){
  card=await q(e,`SELECT c.* FROM community_cards c JOIN community_partner_consent pc ON pc.card=c.id JOIN members m ON m.id=c.owner WHERE c.id=? AND pc.agent_id=? AND pc.chat_id=? AND c.state='live' AND c.expires>unixepoch() AND m.status='active' AND m.adult_assurance_status='passed' AND m.telegram_user_id=c.tg`,main.post,p.agent_id,p.chat_id).first();
  if(!card)return;
  if(card.kind==='spotlight')photo=(await q(e,'SELECT photo FROM community_spotlight WHERE card=? AND consent IS NOT NULL',card.id).first())?.photo;
 }
 let payload=partnerPayload(slot,now,main,card,photo);if(!payload)return;
 let crownEvent=null;
 if(earlyEvent)crownEvent=earlyEvent;
 else if(slot.type==='contestant'){try{crownEvent=await q(e,'SELECT round,slug FROM community_crown_slots WHERE slot=?',slot.key).first()}catch{} }

 const fresh=await partnerConfigured(e);if(fresh?.agent_id!==p.agent_id||fresh.chat_id!==p.chat_id||fresh.revision!==p.revision )return;
 const latestSettings=await q(e,'SELECT * FROM community_controls WHERE id=1').first();
 if(latestSettings?.paused||(!earlyEvent&&slot.type!=='guide'&&schedule(Date.now(),latestSettings)?.key!==slot.key))return;
 if(earlyEvent&&!await loadApproved(e,earlyEvent,Date.now()).catch(()=>false))return;
 const claim=await q(e,`INSERT OR IGNORE INTO community_partner_log(agent_id,slot,chat_id,at,state,card) VALUES(?,?,?,?,'sending',?)`,p.agent_id,slot.key,p.chat_id,Math.floor(now/1000),card?.id??null).run();
 if(!claim.meta.changes)return;
 let crownState='generic';
 try{
  if(crownEvent){
   const exactClaim=await q(e,"INSERT OR IGNORE INTO community_partner_crown_posts(agent_id,slot,round,slug,display_state) VALUES(?,?,?,?,'generic')",p.agent_id,slot.key,crownEvent.round,crownEvent.slug).run();
   if(!exactClaim.meta.changes)throw Error();
   if(earlyEvent&&!await loadApproved(e,earlyEvent,Date.now()).catch(()=>false))throw Error();
   const candidate=await loadCrown(e,crownEvent,p.chat_id,Date.now()).catch(()=>null);
   const rendered=fylAnnouncementBody(crownEvent,candidate);crownState=rendered.displayState;
   if(crownState==='identified')payload=['sendMessage',rendered.body];
  }
  if(card&&!await q(e,`SELECT 1 FROM community_cards c JOIN community_partner_consent pc ON pc.card=c.id JOIN members m ON m.id=c.owner WHERE c.id=? AND pc.agent_id=? AND pc.chat_id=? AND c.state='live' AND c.expires>unixepoch() AND m.status='active' AND m.adult_assurance_status='passed' AND m.telegram_user_id=c.tg`,card.id,p.agent_id,p.chat_id).first())throw Error();
  const r=await verified.api(payload[0],{...payload[1],chat_id:verified.chat.id,protect_content:true,disable_notification:true});
  if(r?.chat?.id!==verified.chat.id||!Number.isSafeInteger(r.message_id)||r.message_id<=0)throw Error();
  if(crownEvent)await e.DB.batch([q(e,"UPDATE community_partner_log SET state='sent',mid=? WHERE agent_id=? AND slot=? AND state='sending'",r.message_id,p.agent_id,slot.key),q(e,"UPDATE community_partner_crown_posts SET display_state=? WHERE agent_id=? AND slot=?",crownState,p.agent_id,slot.key)]);
  else await q(e,"UPDATE community_partner_log SET state='sent',mid=? WHERE agent_id=? AND slot=? AND state='sending'",r.message_id,p.agent_id,slot.key).run();
  if(card&&!await q(e,"SELECT 1 FROM community_cards WHERE id=? AND state='live' AND expires>unixepoch()",card.id).first())await removePartnerCard(e,card.id,transport);
 }catch{await q(e,"UPDATE community_partner_log SET state='check' WHERE agent_id=? AND slot=? AND state='sending'",p.agent_id,slot.key).run()}
}
