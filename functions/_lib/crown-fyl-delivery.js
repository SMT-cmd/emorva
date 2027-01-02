import {liveCrownConfig,liveCrownPublic,crownStore,crownRules,crownCollecting} from './crown-build-wave.js';
import {crownContestantReady,crownVotingWindow} from './crown-onboarding-schedule.js';
import {fylConsentVersion,fylConsentInstalled} from './crown-fyl-consent.js';
import {crownAnnouncementText,crownChannelEnabled} from './crown-channel-announcement.js';
import {slugOK} from './crown-entries.js';
const origin='https://emorva.afrinethub.com.ng';
export const fylCrownUrl=origin+'/fyl-connect/crown';
const safeName=n=>typeof n==='string'&&/^[\p{L}][\p{L}\p{M} ’'-]{1,35}$/u.test(n);
export const fylContestantUrl=(round,slug)=>slugOK(round)&&slugOK(slug)?origin+'/vote/'+round+'/'+slug+'?agentInvite=fyl-connect':null;
export function fylAnnouncementBody(event,candidate){
 const page=candidate?.identified&&safeName(candidate.name)?fylContestantUrl(event.round,event.slug):null;
 if(!page)return {displayState:'generic',body:{text:'👑 EMORVA CROWN\nView the official contestants and enter free if eligible. Contest terms apply.',link_preview_options:{is_disabled:true},reply_markup:{inline_keyboard:[[{text:'View Crown contestants / enter free',url:fylCrownUrl}]]}}};
 return {displayState:'identified',body:{text:crownAnnouncementText(event.round,event.slug,candidate.name,true,candidate.voteOpen,{page,enter:fylCrownUrl}),parse_mode:'HTML',link_preview_options:{url:page,prefer_large_media:true},reply_markup:{inline_keyboard:[[{text:candidate.voteOpen?'Vote for this contestant':'View contestant',url:page}],[{text:'Enter Crown free',url:fylCrownUrl}]]}}};
}
// The generic mirror may only follow a currently eligible, confirmed main event.
export async function loadFylMainApproved(env,event,now=Date.now()){
 if(!event||!slugOK(event.round)||!slugOK(event.slug)||!crownChannelEnabled(env))return false;
 const config=liveCrownConfig(env,origin);if(!liveCrownPublic(env,config))return false;
 const db=await crownStore(config),round=await db.prepare("SELECT * FROM crown_rounds WHERE id=? AND enabled=1 AND opens_ms<=? AND closes_ms>?").bind(event.round,now,now).first();if(!round)return false;
 const rules=await crownRules(db,round,env,now);if(!rules?.digest)return false;
 const entry=await db.prepare("SELECT e.member_id FROM crown_entries e JOIN crown_channel_announcements a ON a.round_id=e.round_id AND a.slug=e.slug WHERE e.round_id=? AND e.slug=? AND e.consent_ms>0 AND e.approved_ms>0 AND e.withdrawn_ms IS NULL AND a.confirmed_ms IS NOT NULL AND a.message_id IS NOT NULL").bind(event.round,event.slug).first();if(!entry)return false;
 if(config.mode==="paystack-direct"&&!await db.prepare("SELECT 1 FROM crown_direct_entry_consents WHERE round_id=? AND slug=? AND rules_digest=?").bind(event.round,event.slug,rules.digest).first())return false;
 const member=await env.DB.prepare("SELECT id,status,adult_assurance_status FROM members WHERE id=?").bind(entry.member_id).first();return (await crownContestantReady(env,member)).ready===true;
}
// Only a currently public, founder-approved eligible adult with fresh consent for this exact group.
// The main-channel send receipt binds the FYL mirror to the same contestant event.
export async function loadFylCrownCandidate(env,event,chatId,now=Date.now()){
 if(!event||!slugOK(event.round)||!slugOK(event.slug)||!crownChannelEnabled(env))return null;
 const config=liveCrownConfig(env,origin);if(!liveCrownPublic(env,config))return null;
 const db=await crownStore(config);if(!await fylConsentInstalled(db))return null;
 const round=await db.prepare('SELECT * FROM crown_rounds WHERE id=? AND enabled=1 AND opens_ms<=? AND closes_ms>?').bind(event.round,now,now).first();if(!round)return null;
 const rules=await crownRules(db,round,env,now);if(!rules?.digest)return null;
 const entry=await db.prepare(`SELECT e.member_id,e.display_name FROM crown_entries e JOIN crown_channel_announcements a ON a.round_id=e.round_id AND a.slug=e.slug JOIN crown_fyl_announcement_consents c ON c.round_id=e.round_id AND c.slug=e.slug WHERE e.round_id=? AND e.slug=? AND e.consent_ms>0 AND e.approved_ms>0 AND e.withdrawn_ms IS NULL AND a.confirmed_ms IS NOT NULL AND a.message_id IS NOT NULL AND c.consent_version=? AND c.chat_id=? AND c.consent_ms<=?`).bind(event.round,event.slug,fylConsentVersion,chatId,now).first();if(!entry||!safeName(entry.display_name))return null;
 if(config.mode==='paystack-direct'&&!await db.prepare('SELECT 1 FROM crown_direct_entry_consents WHERE round_id=? AND slug=? AND rules_digest=?').bind(event.round,event.slug,rules.digest).first())return null;
 const member=await env.DB.prepare('SELECT id,status,adult_assurance_status FROM members WHERE id=?').bind(entry.member_id).first();if(!(await crownContestantReady(env,member)).ready)return null;
 const voting=await crownVotingWindow(db,env,round,now);
 return {identified:true,name:entry.display_name,voteOpen:voting?.open===true&&crownCollecting(env,config)};
}
