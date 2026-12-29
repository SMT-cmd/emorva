import {crownGalleryCanonical,crownGalleryPreviewUrl} from './crown-gallery-metadata.js';
import {crownChannelEnabled} from './crown-channel-announcement.js';
import {crownScheduleEnv,crownVotingWindow} from './crown-onboarding-schedule.js';
import {CROWN_ORIGIN,liveCrownConfig,liveCrownPublic,crownStore,crownRules,crownCollecting} from './crown-build-wave.js';
export const replacementAction='crown-first-gallery-replacement';
export const replacementEditAction='edit-crown-first-gallery-preview-v2';
export const replacementRound='emorva-crown-jan7-2027';
export function galleryReplacementContent(voteOpen){
 return {method:'sendMessage',body:{
   text:'👑 <b>EMORVA CROWN</b>\n\nA new contestant has joined Emorva Crown! Show your support. '+(voteOpen?'Voting is open! <a href="'+crownGalleryPreviewUrl+'#leaderboard">Vote for your favourite</a>.':'<a href="'+crownGalleryPreviewUrl+'#leaderboard">View contestants</a> while we wait for voting to open.')+'\n\nLadies aged 18+, think you have what it takes? <a href="'+crownGalleryCanonical+'#join-crown">Enter Crown free</a>.\n\nContest terms apply.',
   parse_mode:'HTML',link_preview_options:{url:crownGalleryPreviewUrl,prefer_large_media:true},disable_notification:true
 }};
}
// Fixed owner-authorized one-time replacement slot with no entrant-specific
// data. Require actual open published round and a confirmed earlier receipt.
// Never modifies or reuses the original receipt or its message ID.
export async function crownGalleryReplacementSlot(env,now){
 if(!crownChannelEnabled(env)||crownScheduleEnv(env,'CROWN_SCHEDULED_ROUND_ID')!==replacementRound)return null;
 const config=liveCrownConfig(env,CROWN_ORIGIN);
 if(!liveCrownPublic(env,config))return null;
 const db=await crownStore(config);
 const round=await db.prepare('SELECT id,opens_ms,closes_ms FROM crown_rounds WHERE enabled=1 AND opens_ms<=? AND closes_ms>? ORDER BY opens_ms DESC LIMIT 1').bind(now,now).first();
 if(round?.id!==replacementRound)return null;
 const rules=await crownRules(db,round,env,now);if(!rules)return null;
 const verified=await db.prepare(`SELECT count(*) n FROM crown_channel_announcements a JOIN crown_entries e ON e.round_id=a.round_id AND e.slug=a.slug
 JOIN crown_direct_entry_consents c ON c.round_id=e.round_id AND c.slug=e.slug AND c.rules_digest=?
 WHERE a.round_id=? AND a.confirmed_ms IS NOT NULL AND a.message_id>0 AND e.approved_ms>0 AND e.consent_ms>0 AND e.withdrawn_ms IS NULL`).bind(rules.digest,round.id).first();
 if(!(verified?.n>0))return null;
 const paid=(await crownVotingWindow(db,env,round,now)).open&&crownCollecting(env,config);
 return {key:replacementAction+'-'+replacementRound,content:galleryReplacementContent(paid)};
}
