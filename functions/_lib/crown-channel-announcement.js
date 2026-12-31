import {welcomeChannel,welcomeTelegram} from './telegram-channel-welcome.js';
import {crownScheduleEnv} from './crown-onboarding-schedule.js';
import {crownGalleryCanonical,crownGalleryPreviewUrl} from './crown-gallery-metadata.js';
import {channelConsentVersion} from './crown-channel-consent.js';
import {slugOK} from './crown-entries.js';
const origin='https://emorva.afrinethub.com.ng';
export const crownChannelEnabled=env=>crownScheduleEnv(env,'CROWN_CHANNEL_ANNOUNCEMENTS')==='approved';
const textName=n=>typeof n==='string' && /^[\p{L}][\p{L}\p{M} ’'-]{1,35}$/u.test(n);
const escapeHTML=x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const publicEntryUrl=(round,slug)=>origin+'/vote/'+round+'/'+slug;
const anchor=(href,label)=>'<a href="'+escapeHTML(href)+'">'+escapeHTML(label)+'</a>';
export function crownAnnouncementText(round,slug,name,identified,voteOpen,links=null){
 const personal=identified&&textName(name)&&slugOK(round)&&slugOK(slug);
 const page=personal?(links?.page??publicEntryUrl(round,slug)):crownGalleryPreviewUrl+'#leaderboard';
 const label=voteOpen?(personal?'Vote for '+name:'Vote for a contestant'):(personal?'View '+name+'’s contestant page':'View contestants');
 return '👑 EMORVA CROWN\n'+(personal?'Meet '+escapeHTML(name)+', our newest Emorva Crown contestant!':'A new contestant has joined Emorva Crown!')+'\n'+
 anchor(page,label)+'\n\nLadies aged 18+: '+anchor(links?.enter??origin+'/crown#join-crown','Enter Crown free')+'\nContest terms apply.';
}
// Caller is the authenticated founder moderation/explicit retry route, already
// scoped to the live round. Recheck eligibility and consent before claiming.
export async function postCrownAnnouncement({db,env,round,slug,now=Date.now(),voteOpen=false,rulesDigest=null,eligible,transport}){
 if(!crownChannelEnabled(env)||!env.DB||!env.TELEGRAM_BOT_TOKEN||!slugOK(round)||!slugOK(slug)||typeof eligible!=='function')return 'disabled';
 const prior=await db.prepare('SELECT message_id FROM crown_channel_announcements WHERE round_id=? AND slug=?').bind(round,slug).first();
 if(prior)return prior.message_id?'posted':'unconfirmed';
 const api=(method,body={})=>welcomeTelegram(env,method,body,transport);
 const state=await env.DB.prepare("SELECT chat_id,enabled FROM staged_telegram_channel_welcome WHERE key='main'").bind().first();
 if(state?.enabled!==1)return 'unavailable';
 const me=await api('getMe'),chat=await api('getChat',{chat_id:welcomeChannel});
 if(me?.is_bot!==true||String(me.username).toLowerCase()!=='emorvabot'||chat?.type!=='channel'||String(chat.username).toLowerCase()!=='emorva'||String(chat.id)!==state.chat_id)return 'unavailable';
 const admin=await api('getChatMember',{chat_id:chat.id,user_id:me.id});
 if(admin?.status!=='administrator'||admin.can_post_messages!==true)return 'unavailable';
 const loadEntry=()=>db.prepare(`SELECT e.member_id,e.display_name,CASE WHEN c.consent_ms IS NOT NULL THEN 1 ELSE 0 END identified
 FROM crown_entries e LEFT JOIN crown_channel_announcement_consents c ON c.round_id=e.round_id AND c.slug=e.slug AND c.consent_version=?
 JOIN crown_rounds r ON r.id=e.round_id
 WHERE e.round_id=? AND e.slug=? AND e.consent_ms>0 AND e.approved_ms>0 AND e.withdrawn_ms IS NULL AND r.enabled=1 AND r.opens_ms<=? AND r.closes_ms>?`).bind(channelConsentVersion,round,slug,now,now).first();
 const entry=await loadEntry();
 if(!entry||!await eligible(entry.member_id))return 'ineligible';
 if(rulesDigest){
   const accepted=await db.prepare("SELECT 1 accepted FROM crown_direct_entry_consents WHERE round_id=? AND slug=? AND rules_digest=?").bind(round,slug,rulesDigest).first();
   if(accepted?.accepted!==1)return 'ineligible';
 }
 // Claim before external delivery. Only confirmed messages receive a receipt.
 // An ambiguous timeout is not safe to replay; founder can reconcile manually.
 const claim=await db.prepare(`INSERT INTO crown_channel_announcements(round_id,slug,attempted_ms)
 SELECT round_id,slug,? FROM crown_entries WHERE round_id=? AND slug=? AND withdrawn_ms IS NULL AND approved_ms>0 AND consent_ms>0
 ON CONFLICT(round_id,slug) DO NOTHING`).bind(now,round,slug).run();
 if(claim.meta?.changes!==1)return 'unconfirmed';
 // Capture final preference and withdrawal state again after the durable claim,
 // including revocations made between approval and delivery. Never replay.
 const current=await loadEntry();
 if(!current||current.member_id!==entry.member_id||!await eligible(current.member_id))return 'unconfirmed';
 const identified=current.identified===1&&textName(current.display_name);
 const text=crownAnnouncementText(round,slug,current.display_name,identified,voteOpen);
 // Telegram obtains the image from public website-generated OG metadata.
 // No direct portrait upload, byte access or private media. Named previews
 // require explicit contestant consent; generic previews are brand-only.
 const result=await api('sendMessage',{chat_id:chat.id,text,parse_mode:'HTML',
   link_preview_options:{url:identified?publicEntryUrl(round,slug):crownGalleryPreviewUrl,prefer_large_media:true},disable_notification:true});
 if(String(result?.chat?.id)!==String(chat.id)||!Number.isSafeInteger(result?.message_id)||result.message_id<=0)return 'unconfirmed';
 await db.prepare('UPDATE crown_channel_announcements SET confirmed_ms=?,message_id=? WHERE round_id=? AND slug=? AND message_id IS NULL').bind(now,result.message_id,round,slug).run();
 return 'posted';
}
