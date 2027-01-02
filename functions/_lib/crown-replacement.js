import {ApiError} from "./auth.js";
import {validatePortrait,slugOK} from "./crown-entries.js";
import {validateFocus} from "./crown-portrait-position.js";

// A random, persisted Founder flag task is the one-time replacement authorization.
// Deriving its replacement key allows the Crown database to enforce exactly one
// replacement transaction without a cross-database transaction or schema change.
export async function replacementGrant(env,round,entry){
 if(!entry||entry.approved_ms!=null||entry.withdrawn_ms!=null)return null;
 const installed=await env.DB.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='review_tasks'").bind().first();
 if(!installed)return null;
 const flag=await env.DB.prepare("SELECT id,flagged,flag_by FROM review_tasks WHERE kind='crown' AND round=? AND ref=? AND applicant=? AND flagged IS NOT NULL AND flag_by IS NOT NULL AND outcome IS NULL").bind(round,entry.slug,entry.member_id).first();
 return grantForFlag(entry,flag);
}
export async function grantForFlag(entry,flag){
 if(!entry||!flag?.id||!flag.flagged||!flag.flag_by)return null;
 const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(flag.id+":"+flag.flagged));
 const key="replacement-"+Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,"0")).join("")+".jpg";
 return {key,required:entry.photo_key!==key};
}

export async function replaceFlaggedPortrait({env,db,round,member,body,now,rulesDigest}){
 if(!slugOK(body.slug)||typeof rulesDigest!=="string")throw new ApiError(400,"Choose your entry.");
 const entry=await db.prepare("SELECT * FROM crown_entries WHERE round_id=? AND slug=? AND member_id=? AND approved_ms IS NULL AND withdrawn_ms IS NULL").bind(round,body.slug,member.id).first();
 const grant=await replacementGrant(env,round,entry);
 if(!grant?.required)throw new ApiError(409,"No portrait replacement is requested for this entry. Refresh to check.");
 if(!await db.prepare("SELECT 1 FROM crown_direct_entry_consents WHERE round_id=? AND slug=? AND rules_digest=?").bind(round,entry.slug,rulesDigest).first())throw new ApiError(409,"Your original contest rules must still apply.");
 const {bytes}=validatePortrait({...body,name:entry.display_name});
 if(await db.prepare("SELECT 1 FROM crown_photos WHERE photo_key=? AND jpeg=?").bind(entry.photo_key,bytes.buffer).first())throw new ApiError(400,"Choose a different portrait.");
 const focus=validateFocus(body.focus),key=grant.key;
 const changed=await db.batch([
  db.prepare("UPDATE crown_entries SET photo_key=?,consent_ms=? WHERE round_id=? AND slug=? AND member_id=? AND photo_key=? AND approved_ms IS NULL AND withdrawn_ms IS NULL AND EXISTS(SELECT 1 FROM crown_rounds WHERE id=? AND enabled=1 AND opens_ms<=? AND closes_ms>?) AND EXISTS(SELECT 1 FROM crown_direct_entry_consents WHERE round_id=? AND slug=? AND rules_digest=?)").bind(key,now,round,entry.slug,member.id,entry.photo_key,round,now,now,round,entry.slug,rulesDigest),
  db.prepare("INSERT INTO crown_photos(photo_key,jpeg) SELECT ?,? WHERE changes()=1").bind(key,bytes.buffer),
  ...(focus?[db.prepare("INSERT INTO crown_portrait_positions(photo_key,x,y) SELECT ?,?,? WHERE changes()=1").bind(key,focus.x,focus.y)]:[]),
  db.prepare("DELETE FROM crown_photos WHERE photo_key=? AND EXISTS(SELECT 1 FROM crown_entries WHERE round_id=? AND slug=? AND member_id=? AND photo_key=?)").bind(entry.photo_key,round,entry.slug,member.id,key)
 ]);
 if(changed[0].meta.changes!==1||changed[1].meta.changes!==1)throw new ApiError(409,"This entry changed. Refresh before trying again.");
 return {ok:true};
}
