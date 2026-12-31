import {ApiError} from "./auth.js";
const q=(env,s,...args)=>env.DB.prepare(s).bind(...args);
// Recruitment approval is independent from the agent's own matchmaking age status.
export const reviewerRole="SELECT a.agent_id,p.display_name FROM referral_credit_agents a JOIN staged_agent_applications p ON p.member_id=a.agent_id AND p.state='approved' JOIN members am ON am.id=a.agent_id AND am.status IN ('pending','active') WHERE a.state='active' AND am.adult_assurance_status<>'failed' AND coalesce(am.identity_status,'')<>'rejected'";
export const network="SELECT n.member_id,n.agent_id,a.display_name FROM staged_agent_network_assignments n JOIN ("+reviewerRole+") a ON a.agent_id=n.agent_id JOIN members m ON m.id=n.member_id AND m.status IN ('pending','active') WHERE n.member_id<>n.agent_id AND NOT EXISTS(SELECT 1 FROM member_block_pairs b WHERE b.member_a=n.member_id AND b.member_b=n.agent_id)";
const direct="SELECT p.member_id,p.agent_id,p.display_name FROM ("+network+") p JOIN agent_signup_provenance proof ON proof.member_id=p.member_id AND proof.agent_id=p.agent_id AND proof.source='verified_email_signup' AND proof.consent_version=1 WHERE 1=1";
export const eligible=direct+" AND p.member_id=?";
export const assigned=" FROM review_tasks t JOIN ("+direct+") a ON a.agent_id=t.agent AND a.member_id=t.applicant ";
export async function assign(env,kind,applicant,ref,round,agent){
 if(typeof agent!=="string"||!agent)return;
 const id=crypto.randomUUID();
 const insert=q(env,`INSERT OR IGNORE INTO review_tasks(id,kind,applicant,ref,round,agent)
 SELECT ?,?,member_id,?,?,agent_id FROM (${eligible}) WHERE 1=1 AND agent_id=?`,id,kind,ref,round,applicant,agent);
 const ops=[insert];
 if(kind==="age"&&round!=="match")ops.push(q(env,`UPDATE age_alerts SET due=unixepoch()+900 WHERE review_id=? AND kind='pending'
 AND EXISTS(SELECT 1 ${assigned} WHERE t.id=? AND EXISTS(SELECT 1 FROM members WHERE id=t.agent AND telegram_user_id IS NOT NULL))`,ref,id));
 await env.DB.batch(ops);
}
export async function requireTask(env,actor,kind,ref,round="",applicant=null){
 const task=await q(env,"SELECT t.id,t.applicant"+assigned+"WHERE t.agent=? AND t.kind=? AND t.ref=? AND t.round=? AND t.outcome IS NULL AND t.flagged IS NULL AND t.created>unixepoch()-604800",actor,kind,ref,round).first();
 if(!task||(applicant&&task.applicant!==applicant))throw new ApiError(403,"This review is unavailable. Refresh your list.");
 return task;
}
export async function finishCrown(env,round,ref,decision,actor){
 await q(env,"UPDATE review_tasks SET outcome=?,actor=? WHERE kind='crown' AND round=? AND ref=? AND outcome IS NULL",decision,actor,round,ref).run();
}

export async function recommend(env,actor,id,decision){
 if(!["approve","decline"].includes(decision))throw new ApiError(400,"Choose a recommendation.");
 // Authorization and idempotency are evaluated in the same statement.
 const changed=await q(env,`INSERT OR IGNORE INTO review_recommendations(task_id,reviewer,decision)
 SELECT t.id,?,? ${assigned} WHERE t.agent=? AND t.id=? AND t.outcome IS NULL AND t.flagged IS NULL AND t.created>unixepoch()-604800
 AND ((t.kind='crown' AND EXISTS(SELECT 1 FROM admin_audit WHERE actor=? AND action='crown:view' AND subject=t.id)) OR
 (t.kind='age' AND t.round='match' AND EXISTS(SELECT 1 FROM manual_age_reviews r JOIN member_profiles p ON p.member_id=r.member_id
 WHERE r.id=substr(t.ref,7) AND r.member_id=t.applicant AND r.state IN ('pending','passed') AND r.age=p.age_years)))`,actor,decision,actor,id,actor).run();
 if(!changed.meta.changes){
  const prior=await q(env,"SELECT r.decision"+assigned+"JOIN review_recommendations r ON r.task_id=t.id AND r.reviewer=t.agent WHERE t.agent=? AND t.id=? AND t.outcome IS NULL AND t.flagged IS NULL",actor,id).first();
  if(prior?.decision===decision)return;
  throw new ApiError(409,"Review unavailable or already recommended. Refresh the list.");
 }
}
export async function clearMatch(env,actor,owner,id,decision){
 if(!owner)throw new ApiError(403,"Only the Founder can finalize matchmaking clearance.");
 if(!["approve","decline"].includes(decision))throw new ApiError(400,"Choose a decision.");
 const changed=await q(env,`UPDATE review_tasks SET outcome=?,actor=?,seen=NULL
 WHERE id IN (SELECT t.id FROM review_tasks t JOIN staged_founder_roles f ON f.member_id=? WHERE t.id=? AND t.round='match' AND t.kind='age' AND t.outcome IS NULL
 AND EXISTS(SELECT 1 FROM members m JOIN manual_age_reviews r ON r.member_id=m.id JOIN member_profiles p ON p.member_id=m.id
 WHERE m.id=t.applicant AND m.id<>? AND r.id=substr(t.ref,7) AND (?='decline' OR (m.status='active' AND m.adult_assurance_status='passed' AND r.state='passed' AND r.age=p.age_years))))`,decision,actor,actor,id,actor,decision).run();
 if(!changed.meta.changes)throw new ApiError(409,"Refresh the list. A private age check must pass first.");
}
