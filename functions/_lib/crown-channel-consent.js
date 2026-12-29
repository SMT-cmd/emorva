import {ApiError} from './auth.js';
export const channelConsentVersion='telegram-portrait-v1';
export async function ownPendingCrownChannelConsent(db,round,memberId,now){
 const row=await db.prepare(`SELECT CASE WHEN c.consent_version=? THEN 1 ELSE 0 END optedIn FROM crown_entries e JOIN crown_rounds r ON r.id=e.round_id
 LEFT JOIN crown_channel_announcement_consents c ON c.round_id=e.round_id AND c.slug=e.slug
 WHERE e.round_id=? AND e.member_id=? AND e.approved_ms IS NULL AND e.withdrawn_ms IS NULL AND e.consent_ms>0 AND r.enabled=1 AND r.opens_ms<=? AND r.closes_ms>?`).bind(channelConsentVersion,round,memberId,now,now).first();
 return row?{optedIn:row.optedIn===1,version:channelConsentVersion}:null;
}
export async function setOwnPendingCrownChannelConsent({db,round,memberId,version,optedIn,now}){
 if(!memberId||version!==channelConsentVersion||typeof optedIn!=='boolean')throw new ApiError(400,'Confirm the current optional Telegram announcement preference.');
 const pending=await ownPendingCrownChannelConsent(db,round,memberId,now);
 if(!pending)throw new ApiError(409,'Only your own pending entry can change this preference before approval.');
 if(optedIn){
   const out=await db.prepare(`INSERT INTO crown_channel_announcement_consents(round_id,slug,consent_ms,consent_version)
   SELECT e.round_id,e.slug,?,? FROM crown_entries e JOIN crown_rounds r ON r.id=e.round_id
   WHERE e.round_id=? AND e.member_id=? AND e.approved_ms IS NULL AND e.withdrawn_ms IS NULL AND e.consent_ms>0 AND r.enabled=1 AND r.opens_ms<=? AND r.closes_ms>?
   ON CONFLICT(round_id,slug) DO UPDATE SET consent_ms=excluded.consent_ms,consent_version=excluded.consent_version`).bind(now,version,round,memberId,now,now).run();
   if(out.meta?.changes!==1)throw new ApiError(409,'Your entry has changed; refresh to check.');
 }else{
   const out=await db.prepare(`DELETE FROM crown_channel_announcement_consents WHERE round_id=? AND slug IN (
    SELECT e.slug FROM crown_entries e JOIN crown_rounds r ON r.id=e.round_id WHERE e.round_id=? AND e.member_id=?
    AND e.approved_ms IS NULL AND e.withdrawn_ms IS NULL AND e.consent_ms>0 AND r.enabled=1 AND r.opens_ms<=? AND r.closes_ms>?)`).bind(round,round,memberId,now,now).run();
   if(out.meta?.changes!==1&&!await ownPendingCrownChannelConsent(db,round,memberId,now))throw new ApiError(409,'Your entry has changed; refresh to check.');
 }
 return {optedIn,version};
}
