import {agentReleaseEnv} from "./agent-release-config.js";
import {ApiError} from "./auth.js";
export const rosterEnabled=env=>agentReleaseEnv(env,"EMORVA_AGENT_ROSTER_SCHEMA")==="ready"&&agentReleaseEnv(env,"EMORVA_AGENT_ROSTER_ENABLED")==="true"&&agentReleaseEnv(env,"AGENT_SIGNUP_PROVENANCE_SCHEMA")==="ready";
const pageSize=25;
const no=()=>new ApiError(409,"Roster sharing is unavailable for this account.");
function labelValue(input){
 if(typeof input!=="string")throw new ApiError(400,"Enter a short display name.");
 const name=input.normalize("NFC").trim().replace(/ +/g," ");
 if(name.length<2||name.length>50||!/^\p{L}[\p{L}\p{M} '\u2019-]*$/u.test(name))throw new ApiError(400,"Use letters for your roster name, without numbers, contacts, or handles.");
 return name;
}
export function createAgentRoster(env){
 const q=(s,...a)=>env.DB.prepare(s).bind(...a);
 const own=id=>q("SELECT e.agent_name,c.label FROM staged_agent_roster_eligible e LEFT JOIN staged_agent_roster_consents c ON c.member_id=e.member_id AND c.agent_id=e.agent_id WHERE e.member_id=?",id).first();
 return {
  async consentStatus(id){
   const e=await own(id);
   // An inactive or blocked member may still clear a previously saved choice.
   const recorded=await q("SELECT 1 AS recorded FROM staged_agent_roster_consents WHERE member_id=?",id).first();
   return {eligible:!!e,shared:!!e?.label,stored:!!recorded,agentName:e?.agent_name??null,label:e?.label??null};
  },
  async share(id,label,consent){
   if(consent!==true)throw no();
   const name=labelValue(label);
   const result=await q("INSERT INTO staged_agent_roster_consents(member_id,agent_id,roster_id,label,consent_version) SELECT member_id,agent_id,?,?,1 FROM staged_agent_roster_eligible WHERE member_id=? ON CONFLICT(member_id) DO NOTHING",crypto.randomUUID(),name,id).run();
   if(result.meta?.changes!==1)throw no();
   return this.consentStatus(id);
  },
  async withdraw(id){
   await q("DELETE FROM staged_agent_roster_consents WHERE member_id=?",id).run();
   return {shared:false,stored:false};
  },
  async roster(id,page=0){
   if(!Number.isSafeInteger(page)||page<0||page>100000)throw new ApiError(400,"Choose a valid page.");
   const a=await q("SELECT a.agent_id FROM website_verified_credit_agents a JOIN members m ON m.id=a.agent_id WHERE a.agent_id=? AND m.status='active' AND m.adult_assurance_status='passed'",id).first();
   if(!a)throw new ApiError(403,"Approved verified agents only.");
   // One statement snapshot: count all consented rows and page from the same
   // private agent-only view; no member IDs or contact/profile fields selected.
   const result=await q(`WITH owned AS (SELECT roster_id,label,gender FROM staged_agent_roster_visible WHERE agent_id=?1),
     totals AS (SELECT count(*) AS total,coalesce(sum(gender='female'),0) AS female,coalesce(sum(gender='male'),0) AS male,coalesce(sum(gender='nonbinary'),0) AS nonbinary,coalesce(sum(gender='not_shared'),0) AS notShared FROM owned)
     SELECT *, (SELECT count(*) FROM agent_signup_provenance p JOIN referral_credit_members l ON l.member_id=p.member_id AND l.agent_id=p.agent_id JOIN email_member_identities e ON e.member_id=p.member_id JOIN members m ON m.id=p.member_id JOIN website_verified_credit_agents a ON a.agent_id=p.agent_id JOIN members agent ON agent.id=a.agent_id AND agent.status='active' AND agent.adult_assurance_status='passed' WHERE p.agent_id=?1 AND p.source='verified_email_signup' AND p.consent_version=1 AND m.status IN ('active','pending') AND NOT EXISTS(SELECT 1 FROM member_block_pairs b WHERE b.member_a=p.member_id AND b.member_b=p.agent_id)) AS verifiedSignupTotal,coalesce((SELECT json_group_array(json_object('id',roster_id,'label',label,'gender',gender)) FROM (SELECT roster_id,label,gender FROM owned ORDER BY roster_id LIMIT ?2 OFFSET ?3)),'[]') AS pageJson FROM totals`,id,pageSize,page*pageSize).first();
   if(!result)throw no();
   const {total,female,male,nonbinary,notShared,verifiedSignupTotal,pageJson}=result;
   return {verifiedSignupTotal,counts:{total,female,male,nonbinary,notShared},members:JSON.parse(pageJson),page,pageSize};
  }
 };
}
