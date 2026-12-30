import {historicalGuideInvites,historicalGuideInviteStatus,recoverHistoricalGuideInvites,historicalGuideRecoveryStatus} from './telegram-historical-guide-invite.js';
import {flushAgentFlyer,flushAgentCheckins,agentCheckinStatus} from './telegram-agent-assistant.js';
import {flushMemberGuideReminders,memberGuideReminderStatus} from './telegram-member-guide.js';
import {channelGuide,onboardingUpdate} from "./telegram-guide.js";
import {replacementAction,replacementEditAction,replacementRound,crownGalleryReplacementSlot} from './crown-gallery-replacement.js';
import {welcomeTelegram,welcomeChannel} from './telegram-channel-welcome.js';
export const endpoint='https://emorva.pages.dev/api/telegram/engagement-post';
const app='https://emorva.afrinethub.com.ng/app',crown='https://emorva.afrinethub.com.ng/crown';
const text=message=>({method:'sendMessage',body:{text:message,parse_mode:'HTML',disable_web_page_preview:true}});
const poll=(question,options)=>({method:'sendPoll',body:{question,options:options.map(text=>({text})),is_anonymous:true,allows_multiple_answers:false}});
const guide=text(channelGuide);
export const recovery=text(`💜 EMORVA UPDATE\nHad trouble completing your registration? We’ve improved Telegram linking and age verification.\n<a href="${app}">Continue where you stopped</a> using your existing account.\nAge verification now uses private manual review. Upload your selfie and age document on Emorva, submit for review, and check your status afterwards.\nLadies, you can also <a href="${crown}#join-crown">join Crown</a> free. Telegram linking is optional for Crown.\nNeed help? <a href="https://t.me/EmorvaSupport">Contact Emorva Support</a>`);
const onboardingAction='onboarding-update-v1',pinnedAction='edit-pinned-welcome-v1',conciseAction='edit-onboarding-concise-v1';
export const daily=Object.freeze([
 poll('Have you created your Emorva account yet?',['Completed','Still registering','Need help','Not yet']),
 text(`💜 Meet new people on your terms. Complete your profile, choose your interests and verify your age to discover eligible adults.\n<a href="${app}">Open Emorva</a>\n18+ only. Mutual consent always.`),
 poll('Where are you based? (Optional, anonymous)',['Lagos','Abuja / FCT','South West (other)','South South','South East','North Central (other)','North East','North West','Outside Nigeria','Prefer not to say']),
 text(`👑 EMORVA CROWN\nLadies aged 18+, free entry is open. Create your Emorva account, verify your age privately, add your public portrait and submit. Telegram linking is optional for Crown.\n<a href="${crown}">Join Crown</a>\nContest terms apply.`),
 poll('What would help you finish your Emorva account?',['Email sign-in','Age verification','Telegram linking','Profile setup','Everything is fine','Not started yet']),
 guide,
 poll('What would you like to see more of on Emorva?',['Account tips','Safety and privacy','Contest updates','Platform features','Other']),
]);
const json=(status,body)=>Response.json(body,{status,headers:{'cache-control':'no-store','x-robots-tag':'noindex'}});
const bytes=h=>Uint8Array.from(h.match(/../g),v=>parseInt(v,16));
const DAY=86400000,start=Date.parse('2026-12-28T00:00:00+01:00');
export function dailySlot(at){
 const local=new Date(at+3600000),day=local.toISOString().slice(0,10),minute=local.getUTCHours()*60+local.getUTCMinutes(),index=Math.floor((at-start)/DAY);
 if(index<0||index>10||minute<20*60+30||minute>=21*60+15)return null;
 return {key:'daily-'+day,content:daily[index%daily.length]};
}
export async function engagementPost(request,env,{publicKey='',expiresAt=0,now=Date.now(),transport=(u,o)=>globalThis.fetch(u,o)}={}){
 if(request.method!=='POST'||request.url!==endpoint||now>=expiresAt*1000||!env.DB||!env.TELEGRAM_BOT_TOKEN||!/^[a-f0-9]{64}$/.test(publicKey))return json(404,{error:'Not found.'});
 const action=request.headers.get('x-emorva-engagement-action')||'',ts=request.headers.get('x-emorva-engagement-time')||'',proof=request.headers.get('x-emorva-engagement-proof')||'';
 if(!['status','recovery','guide','daily','edit-recovery',replacementAction,replacementEditAction,onboardingAction,pinnedAction,conciseAction,'member-reminders','agent-checkins','historical-guide-invites','historical-guide-recovery-v1'].includes(action)||!/^\d{10}$/.test(ts)||Math.abs(now-Number(ts)*1000)>60000||!/^[a-f0-9]{128}$/.test(proof))return json(403,{error:'Operator proof required.'});
 try{const key=await crypto.subtle.importKey('raw',bytes(publicKey),{name:'Ed25519'},false,['verify']);if(!await crypto.subtle.verify('Ed25519',key,bytes(proof),new TextEncoder().encode(['emorva-engagement-v1','POST',endpoint,action,ts].join('\n'))))return json(403,{error:'Invalid proof.'});}catch{return json(403,{error:'Invalid proof.'});}
 const db=env.DB;
 try{
  if(action==='historical-guide-recovery-v1')return json(200,await recoverHistoricalGuideInvites(env,{now,transport}));
  if(action==='daily'&&await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='community_controls'").bind().first())return json(200,{scheduled:false});
  if(action==='historical-guide-invites')return json(200,await historicalGuideInvites(env,{now,transport}));
  if(action==='agent-checkins'){await flushAgentFlyer(env,transport,now).catch(()=>{});return json(200,await flushAgentCheckins(env,{now,transport}));}
  if(action==='member-reminders')return json(200,await flushMemberGuideReminders(env,{now,transport}));
  if(action==='status'){
   const rows=await db.prepare('SELECT key,attempted_ms,confirmed_ms,message_id FROM staged_telegram_engagement_posts ORDER BY attempted_ms').bind().all();
   let replacement=null;try{replacement=await db.prepare('SELECT key,attempted_ms,confirmed_ms,message_id FROM staged_telegram_crown_gallery_replacement').bind().all();}catch{}
   let previewEdit=null;try{previewEdit=await db.prepare('SELECT key,attempted_ms,confirmed_ms,message_id FROM staged_telegram_crown_gallery_preview_edit').bind().all();}catch{}
   let onboarding=null;try{onboarding=await db.prepare('SELECT key,attempted_ms,confirmed_ms,message_id FROM staged_telegram_onboarding_update').bind().all();}catch{}
   let conciseEdits=null;try{conciseEdits=await db.prepare('SELECT key,attempted_ms,confirmed_ms,message_id FROM staged_telegram_onboarding_concise_edit').bind().all();}catch{}
   const memberGuide=await memberGuideReminderStatus(env,now),agentCheckins=await agentCheckinStatus(env,now),historicalGuide=await historicalGuideInviteStatus(env),historicalRecovery=await historicalGuideRecoveryStatus(env);
   return json(200,{...(historicalRecovery?{historicalRecovery}:{}),...(historicalGuide?{historicalGuide}:{}),...(agentCheckins?{agentCheckins}:{}),...(memberGuide?{memberGuide}:{}),posts:rows.results,...(conciseEdits?{conciseEdits:conciseEdits.results}:{}),...(onboarding?{onboarding:onboarding.results}:{}),...(replacement?{replacementPosts:replacement.results}:{}),...(previewEdit?{previewEdits:previewEdit.results}:{})});
  }
  if(action===conciseAction){
   const prior=await db.prepare('SELECT confirmed_ms,message_id FROM staged_telegram_onboarding_concise_edit WHERE key=?').bind(action).first();
   if(prior)return prior.confirmed_ms?json(200,{messageId:prior.message_id,alreadyDone:true}):json(409,{error:'Previous edit unconfirmed; never replay.'});
   const post=await db.prepare("SELECT message_id FROM staged_telegram_onboarding_update WHERE key='onboarding-update-v1' AND confirmed_ms IS NOT NULL").bind().first();
   if(post?.message_id!==16)return json(409,{error:'Confirmed original onboarding announcement required.'});
   const state=await db.prepare("SELECT chat_id,enabled FROM staged_telegram_channel_welcome WHERE key='main'").bind().first();
   if(state?.enabled!==1)return json(409,{error:'Main channel unavailable.'});
   const api=(method,body={})=>welcomeTelegram(env,method,body,transport);
   const me=await api('getMe'),chat=await api('getChat',{chat_id:welcomeChannel});
   if(me?.is_bot!==true||String(me.username).toLowerCase()!=='emorvabot'||chat?.type!=='channel'||String(chat.username).toLowerCase()!=='emorva'||String(chat.id)!==state.chat_id)return json(409,{error:'Channel or bot mismatch.'});
   const member=await api('getChatMember',{chat_id:chat.id,user_id:me.id});
   if(member?.status!=='administrator'||member.can_edit_messages!==true)return json(409,{error:'Bot cannot edit in channel.'});
   const claim=await db.prepare('INSERT INTO staged_telegram_onboarding_concise_edit(key,attempted_ms,message_id) VALUES (?,?,?) ON CONFLICT(key) DO NOTHING').bind(action,now,post.message_id).run();
   if(claim.meta?.changes!==1)return json(409,{error:'Edit already claimed; check status.'});
   const result=await api('editMessageText',{...text(onboardingUpdate).body,chat_id:chat.id,message_id:post.message_id});
   if(String(result?.chat?.id)!==String(chat.id)||result?.message_id!==post.message_id)return json(502,{error:'Edit unconfirmed; never replay.'});
   await db.prepare('UPDATE staged_telegram_onboarding_concise_edit SET confirmed_ms=? WHERE key=? AND confirmed_ms IS NULL AND message_id=?').bind(now,action,post.message_id).run();
   return json(200,{messageId:post.message_id,edited:true});
  }
  if(action===onboardingAction||action===pinnedAction){
   const isEdit=action===pinnedAction;
   const prior=await db.prepare('SELECT confirmed_ms,message_id FROM staged_telegram_onboarding_update WHERE key=?').bind(action).first();
   if(prior)return prior.confirmed_ms?json(200,{messageId:prior.message_id,alreadyDone:true}):json(409,{error:'Previous attempt unconfirmed; never replay.'});
   const state=await db.prepare("SELECT chat_id,enabled,initial_message_id,pinned FROM staged_telegram_channel_welcome WHERE key='main'").bind().first();
   if(state?.enabled!==1||(isEdit&&(!Number.isSafeInteger(state.initial_message_id)||state.initial_message_id<=0||state.pinned!==1)))return json(409,{error:'Confirmed main channel welcome required.'});
   const pollReceipt=isEdit?null:await db.prepare("SELECT message_id FROM staged_telegram_engagement_posts WHERE key='daily-2026-12-28' AND confirmed_ms IS NOT NULL").bind().first();
   if(!isEdit&&(!Number.isSafeInteger(pollReceipt?.message_id)||pollReceipt.message_id<=0))return json(409,{error:'Confirmed signup poll required.'});
   const api=(method,body={})=>welcomeTelegram(env,method,body,transport);
   const me=await api('getMe'),chat=await api('getChat',{chat_id:welcomeChannel});
   if(me?.is_bot!==true||String(me.username).toLowerCase()!=='emorvabot'||chat?.type!=='channel'||String(chat.username).toLowerCase()!=='emorva'||String(chat.id)!==state.chat_id)return json(409,{error:'Channel or bot mismatch.'});
   const member=await api('getChatMember',{chat_id:chat.id,user_id:me.id});
   if(member?.status!=='administrator'||(isEdit?member.can_edit_messages!==true:member.can_post_messages!==true))return json(409,{error:'Bot lacks required channel permission.'});
   if(isEdit&&chat.pinned_message?.message_id!==state.initial_message_id)return json(409,{error:'Current pinned message does not match the original welcome.'});
   const claim=await db.prepare('INSERT INTO staged_telegram_onboarding_update(key,attempted_ms,message_id) VALUES (?,?,?) ON CONFLICT(key) DO NOTHING').bind(action,now,isEdit?state.initial_message_id:null).run();
   if(claim.meta?.changes!==1)return json(409,{error:'Operation already claimed; check status.'});
   const body={...text(isEdit?channelGuide:onboardingUpdate).body,chat_id:chat.id};
   const result=await api(isEdit?'editMessageText':'sendMessage',{...body,...(isEdit?{message_id:state.initial_message_id}:{disable_notification:true,reply_parameters:{message_id:pollReceipt.message_id,allow_sending_without_reply:false}})});
   if(String(result?.chat?.id)!==String(chat.id)||!Number.isSafeInteger(result?.message_id)||result.message_id<=0||(isEdit&&result.message_id!==state.initial_message_id))return json(502,{error:'Telegram operation unconfirmed; never replay.'});
   await db.prepare('UPDATE staged_telegram_onboarding_update SET confirmed_ms=?,message_id=? WHERE key=? AND confirmed_ms IS NULL').bind(now,result.message_id,action).run();
   return json(200,{messageId:result.message_id,edited:isEdit});
  }
  if(action===replacementEditAction){
   const slot=await crownGalleryReplacementSlot(env,now);
   if(!slot)return json(409,{error:'Confirmed prior Crown announcement and current published round required.'});
   const key=replacementEditAction+'-'+replacementRound;
   const prior=await db.prepare('SELECT confirmed_ms,message_id FROM staged_telegram_crown_gallery_preview_edit WHERE key=?').bind(key).first();
   if(prior)return prior.confirmed_ms?json(200,{messageId:prior.message_id,alreadyEdited:true}):json(409,{error:'Previous edit unconfirmed; never replay.'});
   const post=await db.prepare('SELECT message_id FROM staged_telegram_crown_gallery_replacement WHERE key=? AND confirmed_ms IS NOT NULL').bind(slot.key).first();
   if(!Number.isSafeInteger(post?.message_id)||post.message_id<=0)return json(409,{error:'Confirmed replacement message required.'});
   const state=await db.prepare("SELECT chat_id,enabled FROM staged_telegram_channel_welcome WHERE key='main'").bind().first();
   if(state?.enabled!==1)return json(409,{error:'Main channel unavailable.'});
   const api=(method,body={})=>welcomeTelegram(env,method,body,transport);
   const me=await api('getMe'),chat=await api('getChat',{chat_id:welcomeChannel});
   if(me?.is_bot!==true||String(me.username).toLowerCase()!=='emorvabot'||chat?.type!=='channel'||String(chat.username).toLowerCase()!=='emorva'||String(chat.id)!==state.chat_id)return json(409,{error:'Channel or bot mismatch.'});
   const member=await api('getChatMember',{chat_id:chat.id,user_id:me.id});
   if(member?.status!=='administrator'||member.can_edit_messages!==true)return json(409,{error:'Bot cannot edit in channel.'});
   const claim=await db.prepare('INSERT INTO staged_telegram_crown_gallery_preview_edit(key,attempted_ms,message_id) VALUES (?,?,?) ON CONFLICT(key) DO NOTHING').bind(key,now,post.message_id).run();
   if(claim.meta?.changes!==1)return json(409,{error:'Edit already claimed; check delivery.'});
   const {text,parse_mode,link_preview_options}=slot.content.body;
   const result=await api('editMessageText',{chat_id:chat.id,message_id:post.message_id,text,parse_mode,link_preview_options});
   if(String(result?.chat?.id)!==String(chat.id)||result?.message_id!==post.message_id)return json(502,{error:'Edit not confirmed; never replay.'});
   await db.prepare('UPDATE staged_telegram_crown_gallery_preview_edit SET confirmed_ms=? WHERE key=? AND message_id=? AND confirmed_ms IS NULL').bind(now,key,post.message_id).run();
   return json(200,{messageId:result.message_id,edited:true});
  }
  if(action==='edit-recovery'){
   const post=await db.prepare("SELECT message_id FROM staged_telegram_engagement_posts WHERE key='recovery' AND confirmed_ms IS NOT NULL").bind().first();
   const state=await db.prepare("SELECT chat_id,enabled FROM staged_telegram_channel_welcome WHERE key='main'").bind().first();
   if(!post?.message_id||state?.enabled!==1)return json(409,{error:'Recovery post unavailable.'});
   const api=(method,body={})=>welcomeTelegram(env,method,body,transport);
   const me=await api('getMe'),chat=await api('getChat',{chat_id:welcomeChannel});
   if(me?.is_bot!==true||String(me.username).toLowerCase()!=='emorvabot'||chat?.type!=='channel'||String(chat.username).toLowerCase()!=='emorva'||String(chat.id)!==state.chat_id)return json(409,{error:'Channel or bot mismatch.'});
   const member=await api('getChatMember',{chat_id:chat.id,user_id:me.id});
   if(member?.status!=='administrator'||member.can_edit_messages!==true)return json(409,{error:'Bot cannot edit in channel.'});
   const result=await api('editMessageText',{...recovery.body,chat_id:chat.id,message_id:post.message_id});
   if(String(result?.chat?.id)!==String(chat.id)||result?.message_id!==post.message_id)return json(502,{error:'Edit not confirmed.'});
   return json(200,{messageId:result.message_id,edited:true});
  }
  const previous=await db.prepare("SELECT confirmed_ms FROM staged_telegram_engagement_posts WHERE key='recovery'").bind().first();
  if(action!=='recovery'&&action!==replacementAction&&(!previous?.confirmed_ms||now<previous.confirmed_ms+1800000))return json(409,{error:'Recovery notice plus 30 minutes required.'});
  const slot=action===replacementAction?await crownGalleryReplacementSlot(env,now):action==='daily'?dailySlot(now):{key:action,content:action==='recovery'?recovery:guide};
  if(!slot)return json(409,{error:action===replacementAction?'Confirmed prior Crown announcement and current published round required.':'Outside the scheduled evening window.'});
  if(action==='daily'&&!(await db.prepare("SELECT message_id FROM staged_telegram_engagement_posts WHERE key='guide'").bind().first())?.message_id)return json(409,{error:'Guide not confirmed.'});
  const ledger=action===replacementAction?'staged_telegram_crown_gallery_replacement':'staged_telegram_engagement_posts';
  const prior=await db.prepare('SELECT message_id FROM '+ledger+' WHERE key=?').bind(slot.key).first();
  if(prior)return prior.message_id?json(200,{messageId:prior.message_id,alreadyPosted:true}):json(409,{error:'Previous attempt unconfirmed; never replay.'});
  const state=await db.prepare("SELECT chat_id,enabled FROM staged_telegram_channel_welcome WHERE key='main'").bind().first();
  if(state?.enabled!==1)return json(409,{error:'Main channel unavailable.'});
  const api=(method,body={})=>welcomeTelegram(env,method,body,transport);
  const me=await api('getMe'),chat=await api('getChat',{chat_id:welcomeChannel});
  if(me?.is_bot!==true||String(me.username).toLowerCase()!=='emorvabot'||chat?.type!=='channel'||String(chat.username).toLowerCase()!=='emorva'||String(chat.id)!==state.chat_id)return json(409,{error:'Channel or bot mismatch.'});
  const member=await api('getChatMember',{chat_id:chat.id,user_id:me.id});
  if(member?.status!=='administrator'||member.can_post_messages!==true)return json(409,{error:'Bot cannot post in channel.'});
  const claim=await db.prepare('INSERT INTO '+ledger+'(key,attempted_ms) VALUES (?,?) ON CONFLICT(key) DO NOTHING').bind(slot.key,now).run();
  if(claim.meta?.changes!==1)return json(409,{error:'Post already claimed; check delivery.'});
  const result=await api(slot.content.method,{...slot.content.body,chat_id:chat.id,disable_notification:true});
  if(String(result?.chat?.id)!==String(chat.id)||!Number.isSafeInteger(result?.message_id)||result.message_id<=0||(slot.content.method==='sendPoll'&&result.poll?.is_anonymous!==true))return json(502,{error:'Telegram delivery unconfirmed; never replay.'});
  await db.prepare('UPDATE '+ledger+' SET confirmed_ms=?,message_id=? WHERE key=? AND message_id IS NULL').bind(now,result.message_id,slot.key).run();
  return json(200,{messageId:result.message_id,alreadyPosted:false,key:slot.key});
 }catch{return json(502,{error:'Operation unconfirmed; inspect delivery status before any retry.'});}
}
