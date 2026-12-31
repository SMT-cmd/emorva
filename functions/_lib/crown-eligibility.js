import {ApiError} from "./auth.js";
const VERSION="crown-woman-18-v1";
const q=(env,s,...a)=>env.DB.prepare(s).bind(...a);
export const conflictingCrownGender=gender=>gender==="male"||gender==="nonbinary";
export async function crownEligibilityInstalled(env){
 try{return !!await q(env,"SELECT 1 FROM sqlite_master WHERE type='table' AND name='crown_eligibility_declarations'").first()}catch{return false;}
}
export async function crownWomanEligibility(env,memberId,gender){
 if(conflictingCrownGender(gender))return "conflict";
 if(gender==="female")return "declared";
 if(!await crownEligibilityInstalled(env))return "required";
 return await q(env,"SELECT 1 FROM crown_eligibility_declarations WHERE member_id=? AND version=?",memberId,VERSION).first()?"declared":"required";
}
export async function declareCrownWoman(env,memberId,confirmed){
 if(confirmed!==true)throw new ApiError(400,"Confirm that you are a woman aged 18 or older.");
 const p=await q(env,"SELECT gender FROM member_profiles WHERE member_id=?",memberId).first();
 if(conflictingCrownGender(p?.gender))throw new ApiError(403,"Your account details conflict with Crown eligibility. Contact support if your recorded details are incorrect.");
 if(!await crownEligibilityInstalled(env)){
  if(p?.gender==="female")return;
  throw new ApiError(503,"Crown eligibility declaration is temporarily unavailable. Try again.");
 }
 // No changes to the member's existing profile or matchmaking demographics.
 const changed=await q(env,`INSERT INTO crown_eligibility_declarations(member_id,declared_at,version)
 SELECT m.id,unixepoch(),? FROM members m LEFT JOIN member_profiles p ON p.member_id=m.id
 WHERE m.id=? AND m.status IN ('pending','active') AND coalesce(p.gender,'') NOT IN ('male','nonbinary')
 ON CONFLICT(member_id) DO UPDATE SET declared_at=excluded.declared_at,version=excluded.version`,VERSION,memberId).run();
 const saved=await q(env,"SELECT 1 FROM crown_eligibility_declarations WHERE member_id=? AND version=?",memberId,VERSION).first();
 if(changed.meta?.changes!==1||!saved)throw new ApiError(409,"Your account details changed. Refresh and try again.");
}
export async function crownAgeStage(env,member,now){
 if(!member)return null;
 if(member.status==="active"&&member.adult_assurance_status==="passed")return "passed";
 try{
  const r=await q(env,`SELECT CASE WHEN state='pending' AND submitted<=? THEN 'expired' ELSE state END stage FROM manual_age_reviews WHERE member_id=? ORDER BY submitted DESC LIMIT 1`,now-604800000,member.id).first();
  return r?.stage==="passed"?"eligibility":r?.stage||"missing";
 }catch{return "unavailable";}
}
