import {ApiError} from "./auth.js";
const q=(env,s,...args)=>env.DB.prepare(s).bind(...args);
export const eligible="SELECT p.member_id,p.agent_id,a.display_name FROM referral_credit_members p JOIN website_verified_credit_agents a ON a.agent_id=p.agent_id JOIN members am ON am.id=a.agent_id AND am.status='active' AND am.adult_assurance_status='passed' JOIN members m ON m.id=p.member_id AND m.status IN ('pending','active') WHERE p.member_id<>p.agent_id AND NOT EXISTS(SELECT 1 FROM member_block_pairs b WHERE b.member_a=p.member_id AND b.member_b=p.agent_id) AND p.member_id=?";
export const assigned=" FROM review_tasks t JOIN (SELECT p.member_id,p.agent_id,a.display_name FROM referral_credit_members p JOIN website_verified_credit_agents a ON a.agent_id=p.agent_id JOIN members am ON am.id=a.agent_id AND am.status='active' AND am.adult_assurance_status='passed' JOIN members m ON m.id=p.member_id AND m.status IN ('pending','active') WHERE p.member_id<>p.agent_id AND NOT EXISTS(SELECT 1 FROM member_block_pairs b WHERE b.member_a=p.member_id AND b.member_b=p.agent_id)) a ON a.agent_id=t.agent AND a.member_id=t.applicant ";
export async function assign(env,kind,applicant,ref,round,agent){
 if(typeof agent!=="string"||!agent)return;
 const id=crypto.randomUUID();
 const insert=q(env,`INSERT OR IGNORE INTO review_tasks(id,kind,applicant,ref,round,agent)
 SELECT ?,?,member_id,?,?,agent_id FROM (${eligible}) WHERE 1=1 AND agent_id=?`,id,kind,ref,round,applicant,agent);
 const ops=[insert];
 if(kind==="age")ops.push(q(env,`UPDATE age_alerts SET due=unixepoch()+900 WHERE review_id=? AND kind='pending'
 AND EXISTS(SELECT 1 ${assigned} WHERE t.id=? AND EXISTS(SELECT 1 FROM members WHERE id=t.agent AND telegram_user_id IS NOT NULL))`,ref,id));
 await env.DB.batch(ops);
}
export async function requireTask(env,actor,kind,ref,round="",applicant=null){
 const task=await q(env,"SELECT t.id,t.applicant"+assigned+"WHERE t.agent=? AND t.kind=? AND t.ref=? AND t.round=? AND t.outcome IS NULL",actor,kind,ref,round).first();
 if(!task||(applicant&&task.applicant!==applicant))throw new ApiError(403,"This review is unavailable. Refresh your list.");
 return task;
}
export async function finishCrown(env,round,ref,decision,actor){
 await q(env,"UPDATE review_tasks SET outcome=?,actor=? WHERE kind='crown' AND round=? AND ref=? AND outcome IS NULL",decision,actor,round,ref).run();
}
