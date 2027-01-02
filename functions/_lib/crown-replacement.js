import {noticeTable,currentReplacementRequest} from "../../providers/account-updates/worker.mjs";
import {ApiError} from "./auth.js";
import {validatePortrait,slugOK} from "./crown-entries.js";
import {validateFocus} from "./crown-portrait-position.js";
const q=(db,s,...args)=>db.prepare(s).bind(...args);
export async function declinedPermitsInstalled(db){
 return !!await q(db,"SELECT 1 FROM sqlite_master WHERE type='table' AND name='crown_declined_portrait_permits'").first();
}
const noOrders="NOT EXISTS(SELECT 1 FROM crown_live_orders o WHERE o.round_id=e.round_id AND o.slug=e.slug)";
const actualDecline="e.withdrawn_ms IS NOT NULL AND e.approved_ms IS NULL AND EXISTS(SELECT 1 FROM crown_reviews r WHERE r.photo_key=e.photo_key AND r.decision='decline' AND r.reviewer<>e.member_id)";
export async function declinedPortraits(db,round){
 if(!await declinedPermitsInstalled(db))return [];
 const notices=await noticeTable(db);
 const rows=await q(db,`SELECT e.slug,e.display_name,e.withdrawn_ms declined_ms,
 ${notices?"n.state":"'not_installed'"} notificationState,${notices?"n.channel":"NULL"} notificationChannel,
 CASE WHEN p.consumed_ms IS NOT NULL THEN 'used' WHEN p.requested_ms IS NOT NULL THEN 'requested' WHEN ${noOrders} THEN 'available' ELSE 'orders' END state
 FROM crown_entries e LEFT JOIN crown_declined_portrait_permits p ON p.round_id=e.round_id AND p.slug=e.slug
 ${notices?"LEFT JOIN crown_replacement_notices n ON n.event='declined:'||p.replacement_photo_key":""}
 WHERE e.round_id=? AND ${actualDecline} ORDER BY e.withdrawn_ms DESC,e.slug LIMIT 100`,round).all();
 return rows.results;
}
export async function authorizeDeclinedPortrait({db,round,actor,body,now,rulesDigest}){
 if(!actor||body.confirm!==true||!slugOK(body.slug)||typeof rulesDigest!=="string")throw new ApiError(400,"Confirm the exact declined portrait before requesting replacement.");
 if(!await declinedPermitsInstalled(db))throw new ApiError(503,"Declined portrait replacement is not yet installed.");
 // Reject every existing checkout order, even unsettled ones, so a late payment
 // cannot revive a paid or disputed entry. The original decline is retained.
 const result=await q(db,`INSERT OR IGNORE INTO crown_declined_portrait_permits(round_id,slug,original_photo_key,replacement_photo_key,requested_by,requested_ms)
 SELECT e.round_id,e.slug,e.photo_key,?,?,? FROM crown_entries e JOIN crown_rounds r ON r.id=e.round_id
 WHERE e.round_id=? AND e.slug=? AND ${actualDecline} AND ${noOrders}
 AND r.enabled=1 AND r.opens_ms<=? AND r.closes_ms>?
 AND EXISTS(SELECT 1 FROM crown_direct_entry_consents c WHERE c.round_id=e.round_id AND c.slug=e.slug AND c.rules_digest=?)`,crypto.randomUUID()+".jpg",actor,now,round,body.slug,now,now,rulesDigest).run();
 if(result.meta.changes!==1)throw new ApiError(409,"This entry cannot be reopened: it may not be a moderator decline, may have a payment, or may already have a replacement request.");
 return {ok:true};
}
// Explicit individual legacy grant notification; never auto-backfill old grants.
export async function notifyExistingDeclinedPortrait({env,db,round,actor,body,now}){
 if(!actor||body.confirm!==true||!slugOK(body.slug))throw new ApiError(400,"Confirm the selected contestant notification.");
 if(!await noticeTable(db))throw new ApiError(503,"Replacement notifications are not yet installed.");
 const n=await q(db,"SELECT 'declined:'||p.replacement_photo_key event,'declined' source,p.round_id,p.slug,e.member_id FROM crown_declined_portrait_permits p JOIN crown_entries e ON e.round_id=p.round_id AND e.slug=p.slug WHERE p.round_id=? AND p.slug=? AND p.consumed_ms IS NULL",round,body.slug).first();
 if(!n||!await currentReplacementRequest(env,n,now))throw new ApiError(409,"There is no open replacement request for this contestant.");
 const added=await q(db,`INSERT OR IGNORE INTO crown_replacement_notices(event,source,round_id,slug,member_id,created_ms)
 SELECT 'declined:'||p.replacement_photo_key,'declined',p.round_id,p.slug,e.member_id,? FROM crown_declined_portrait_permits p JOIN crown_entries e ON e.round_id=p.round_id AND e.slug=p.slug JOIN crown_rounds r ON r.id=e.round_id
 WHERE p.round_id=? AND p.slug=? AND p.consumed_ms IS NULL AND p.original_photo_key=e.photo_key AND ${actualDecline} AND ${noOrders} AND r.enabled=1 AND r.opens_ms<=? AND r.closes_ms>?`,now,round,body.slug,now,now).run();
 if(!added.meta.changes)throw new ApiError(409,"A notification already exists or the request changed. Check its delivery status.");
 return {ok:true};
}
async function grantForPermit(db,round,entry,installed){
 if(!entry||entry.approved_ms!=null||!installed)return null;
 const p=await q(db,"SELECT original_photo_key,replacement_photo_key,consumed_ms FROM crown_declined_portrait_permits WHERE round_id=? AND slug=?",round,entry.slug).first();
 if(!p)return null;
 if(p.consumed_ms!=null&&entry.photo_key===p.replacement_photo_key&&entry.withdrawn_ms==null)return {key:p.replacement_photo_key,required:false,declined:true};
 if(p.consumed_ms!=null||entry.withdrawn_ms==null||entry.photo_key!==p.original_photo_key)return null;
 const valid=await q(db,`SELECT 1 FROM crown_entries e WHERE e.round_id=? AND e.slug=? AND e.member_id=? AND ${actualDecline} AND ${noOrders}`,round,entry.slug,entry.member_id).first();
 return valid?{key:p.replacement_photo_key,required:true,declined:true}:null;
}

// A random, persisted Founder flag task is the one-time replacement authorization.
// Deriving its replacement key allows the Crown database to enforce exactly one
// replacement transaction without a cross-database transaction or schema change.
export async function replacementGrant(env,db,round,entry){
 if(!entry||entry.approved_ms!=null)return null;
 const permit=await grantForPermit(db,round,entry,await declinedPermitsInstalled(db));
 if(permit||entry.withdrawn_ms!=null)return permit;
 const installed=await q(env.DB,"SELECT 1 FROM sqlite_master WHERE type='table' AND name='review_tasks'").first();
 if(!installed)return null;
 const flag=await q(env.DB,"SELECT id,flagged,flag_by FROM review_tasks WHERE kind='crown' AND round=? AND ref=? AND applicant=? AND flagged IS NOT NULL AND flag_by IS NOT NULL AND outcome IS NULL",round,entry.slug,entry.member_id).first();
 return grantForFlag(entry,flag);
}
export async function grantForFlag(entry,flag){
 if(!entry||!flag?.id||!flag.flagged||!flag.flag_by)return null;
 const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(flag.id+":"+flag.flagged));
 const key="replacement-"+Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,"0")).join("")+".jpg";
 return {key,required:entry.photo_key!==key};
}
export async function queueGrant(entry,flag,permit){
 if(permit?.consumed_ms!=null&&entry.photo_key===permit.replacement_photo_key)return {key:permit.replacement_photo_key,required:false,declined:true};
 return grantForFlag(entry,flag);
}
export async function replaceFlaggedPortrait({env,db,round,member,body,now,rulesDigest}){
 if(!slugOK(body.slug)||typeof rulesDigest!=="string")throw new ApiError(400,"Choose your entry.");
 const entry=await q(db,"SELECT * FROM crown_entries WHERE round_id=? AND slug=? AND member_id=? AND approved_ms IS NULL",round,body.slug,member.id).first();
 const grant=await replacementGrant(env,db,round,entry);
 if(!grant?.required)throw new ApiError(409,"No portrait replacement is requested for this entry. Refresh to check.");
 if(!await q(db,"SELECT 1 FROM crown_direct_entry_consents WHERE round_id=? AND slug=? AND rules_digest=?",round,entry.slug,rulesDigest).first())throw new ApiError(409,"Your original contest rules must still apply.");
 const {bytes}=validatePortrait({...body,name:entry.display_name});
 if(await q(db,"SELECT 1 FROM crown_photos WHERE photo_key=? AND jpeg=?",entry.photo_key,bytes.buffer).first())throw new ApiError(400,"Choose a different portrait.");
 const focus=validateFocus(body.focus),key=grant.key;
 const condition=grant.declined?`${actualDecline} AND ${noOrders} AND EXISTS(SELECT 1 FROM crown_declined_portrait_permits p WHERE p.round_id=e.round_id AND p.slug=e.slug AND p.original_photo_key=e.photo_key AND p.replacement_photo_key=? AND p.consumed_ms IS NULL)`:"e.withdrawn_ms IS NULL";
 const changed=await db.batch([
  q(db,`UPDATE crown_entries AS e SET photo_key=?,consent_ms=?,withdrawn_ms=NULL WHERE round_id=? AND slug=? AND member_id=? AND photo_key=? AND approved_ms IS NULL AND ${condition}
  AND EXISTS(SELECT 1 FROM crown_rounds WHERE id=? AND enabled=1 AND opens_ms<=? AND closes_ms>?) AND EXISTS(SELECT 1 FROM crown_direct_entry_consents WHERE round_id=? AND slug=? AND rules_digest=?)`,key,now,round,entry.slug,member.id,entry.photo_key,...(grant.declined?[key]:[]),round,now,now,round,entry.slug,rulesDigest),
  q(db,"INSERT INTO crown_photos(photo_key,jpeg) SELECT ?,? WHERE changes()=1",key,bytes.buffer),
  ...(focus?[q(db,"INSERT INTO crown_portrait_positions(photo_key,x,y) SELECT ?,?,? WHERE changes()=1",key,focus.x,focus.y)]:[]),
  q(db,"DELETE FROM crown_photos WHERE photo_key=? AND EXISTS(SELECT 1 FROM crown_entries WHERE round_id=? AND slug=? AND member_id=? AND photo_key=?)",entry.photo_key,round,entry.slug,member.id,key),
  ...(grant.declined?[q(db,"UPDATE crown_declined_portrait_permits SET consumed_ms=? WHERE round_id=? AND slug=? AND replacement_photo_key=? AND consumed_ms IS NULL AND EXISTS(SELECT 1 FROM crown_entries WHERE round_id=? AND slug=? AND member_id=? AND photo_key=? AND withdrawn_ms IS NULL)",now,round,entry.slug,key,round,entry.slug,member.id,key)]:[])
 ]);
 if(changed[0].meta.changes!==1||changed[1].meta.changes!==1||grant.declined&&changed.at(-1).meta.changes!==1)throw new ApiError(409,"This entry changed. Refresh before trying again.");
 return {ok:true};
}
