import {ApiError} from './auth.js';
export const fylConsentVersion='fyl-portrait-v1';
export async function fylConsentInstalled(db){try{return !!await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='crown_fyl_announcement_consents'").bind().first()}catch{return false}}
export async function ownFylCrownConsent(db,round,memberId,chatId,now){
 const r=await db.prepare(`SELECT e.slug,CASE WHEN c.consent_version=? AND c.chat_id=? THEN 1 ELSE 0 END optedIn FROM crown_entries e JOIN crown_rounds r ON r.id=e.round_id LEFT JOIN crown_fyl_announcement_consents c ON c.round_id=e.round_id AND c.slug=e.slug WHERE e.round_id=? AND e.member_id=? AND e.withdrawn_ms IS NULL AND e.consent_ms>0 AND r.enabled=1 AND r.opens_ms<=? AND r.closes_ms>?`).bind(fylConsentVersion,chatId,round,memberId,now,now).first();
 return r?{slug:r.slug,optedIn:r.optedIn===1,version:fylConsentVersion}:null;
}
export async function setOwnFylCrownConsent({db,round,memberId,chatId,version,optedIn,now}){
 if(!memberId||!/^-[0-9]+$/.test(chatId||'')||version!==fylConsentVersion||typeof optedIn!=='boolean')throw new ApiError(400,'Confirm the current FYL Connect announcement preference.');
 const own=await ownFylCrownConsent(db,round,memberId,chatId,now);
 if(!own)throw new ApiError(409,'Only your own current, nonwithdrawn entry can change this preference.');
 if(optedIn){const out=await db.prepare(`INSERT INTO crown_fyl_announcement_consents(round_id,slug,consent_ms,consent_version,chat_id) SELECT e.round_id,e.slug,?,?,? FROM crown_entries e JOIN crown_rounds r ON r.id=e.round_id WHERE e.round_id=? AND e.member_id=? AND e.withdrawn_ms IS NULL AND e.consent_ms>0 AND r.enabled=1 AND r.opens_ms<=? AND r.closes_ms>? ON CONFLICT(round_id,slug) DO UPDATE SET consent_ms=excluded.consent_ms,consent_version=excluded.consent_version,chat_id=excluded.chat_id`).bind(now,version,chatId,round,memberId,now,now).run();if(out.meta?.changes!==1)throw new ApiError(409,'Your entry has changed; refresh to check.');}
 else await db.prepare("DELETE FROM crown_fyl_announcement_consents WHERE round_id=? AND slug=?").bind(round,own.slug).run();
 return {slug:own.slug,optedIn,version};
}
// The durable consent is in Crown D1; only queue edits to an existing exact FYL receipt.
export async function queueFylCrownEdit(env,round,slug,chatId){
 try{await env.DB.prepare(`UPDATE community_partner_crown_posts AS p SET edit_version=edit_version+1,edit_status='queued' WHERE round=? AND slug=? AND EXISTS(SELECT 1 FROM community_partner_log l WHERE l.agent_id=p.agent_id AND l.slot=p.slot AND l.chat_id=? AND l.state IN ('sending','sent'))`).bind(round,slug,chatId).run()}catch{}
}
