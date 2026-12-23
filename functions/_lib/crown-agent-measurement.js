import { ApiError } from "./auth.js";
const maxEntrants=500, cohortMin=3, batchSize=75;
export const agentMeasurementInstalled = env => env.CROWN_BW_AGENT_MEASUREMENT_SCHEMA === "ready";
export const agentMeasurementEnabled = env => agentMeasurementInstalled(env) && env.CROWN_BW_AGENT_MEASUREMENT === "approved";

export async function ownCrownAgentConsent(db,roundId,memberId){
  return !!(await db.prepare(`SELECT 1 AS opted FROM crown_agent_measurement_consents c
    JOIN crown_entries e ON e.round_id=c.round_id AND e.slug=c.slug
    WHERE c.round_id=? AND e.member_id=? AND e.withdrawn_ms IS NULL`)
    .bind(roundId,memberId).first());
}

export async function hasEligibleCrownAgent(memberDb,memberId){
  return !!(await memberDb.prepare(`SELECT 1 AS linked FROM referral_credit_members l
    JOIN website_verified_credit_agents a ON a.agent_id=l.agent_id
    JOIN members m ON m.id=l.member_id
    WHERE l.member_id=? AND m.status='active' AND m.adult_assurance_status='passed'`)
    .bind(memberId).first());
}

export async function setCrownAgentConsent({db,env,roundId,memberId,optedIn,now}){
  if(!agentMeasurementInstalled(env) || typeof optedIn!=="boolean" || !memberId)
    throw new ApiError(404,"Agent reporting preference unavailable.");
  if(optedIn){
    if(!agentMeasurementEnabled(env)) throw new ApiError(409,"Agent reporting is not open.");
    if(!await hasEligibleCrownAgent(env.DB,memberId))
      throw new ApiError(409,"This entry does not have an eligible agent link.");
    const result=await db.prepare(`INSERT OR IGNORE INTO crown_agent_measurement_consents(round_id,slug,agreed_ms)
      SELECT round_id,slug,? FROM crown_entries WHERE round_id=? AND member_id=? AND withdrawn_ms IS NULL`)
      .bind(now,roundId,memberId).run();
    if(!result.meta.changes && !await ownCrownAgentConsent(db,roundId,memberId))
      throw new ApiError(404,"No eligible entry found.");
  } else {
    await db.prepare(`DELETE FROM crown_agent_measurement_consents WHERE round_id=? AND slug IN (
      SELECT slug FROM crown_entries WHERE round_id=? AND member_id=?)`)
      .bind(roundId,roundId,memberId).run();
  }
}

// Only called by the founder-authenticated Crown management route. The
// report cannot prove how a member joined: an approved agent association
// can come from either onboarding or the member choosing an agent later.
export async function crownAgentSummary(crownDb,memberDb,roundId,{provenance=false}={}){
  const {results: opted}=await crownDb.prepare(`SELECT e.member_id,c.agreed_ms,r.votes
    FROM crown_agent_measurement_consents c
    JOIN crown_entries e ON e.round_id=c.round_id AND e.slug=c.slug
    JOIN crown_live_results r ON r.round_id=e.round_id AND r.slug=e.slug
    WHERE c.round_id=? AND e.approved_ms IS NOT NULL AND e.withdrawn_ms IS NULL
    ORDER BY e.slug LIMIT ?`).bind(roundId,maxEntrants+1).all();
  if(opted.length>maxEntrants) return {rows:[], limited:true, cohortMin,...(provenance?{recruitmentRows:[]}: {})};
  const details=new Map(opted.map(row=>[row.member_id,row]));
  const groups=new Map(), recruited=new Map();
  for(let i=0;i<opted.length;i+=batchSize){
    const ids=opted.slice(i,i+batchSize).map(row=>row.member_id);
    const {results}=await memberDb.prepare(`SELECT l.member_id,l.agent_id,
       a.display_name,alias.alias,unixepoch(l.created_at)*1000 AS linked_ms
       ${provenance?",unixepoch(p.captured_at)*1000 AS proof_ms":""}
       FROM referral_credit_members l
       JOIN website_verified_credit_agents a ON a.agent_id=l.agent_id
       JOIN members m ON m.id=l.member_id
       LEFT JOIN agent_onboarding_aliases alias ON alias.agent_id=a.agent_id
       ${provenance?`LEFT JOIN agent_signup_provenance p ON p.member_id=l.member_id AND p.agent_id=l.agent_id
          AND p.source='verified_email_signup' AND p.consent_version=1`:""}
       WHERE m.status='active' AND m.adult_assurance_status='passed'
         AND l.member_id IN (${ids.map(()=>"?").join(",")})`).bind(...ids).all();
    for(const row of results){
      const consent=details.get(row.member_id);
      if(!consent || !Number.isSafeInteger(row.linked_ms) || row.linked_ms>=Math.floor(consent.agreed_ms/1000)*1000) continue;
      const group=groups.get(row.agent_id) || {agent:row.display_name, alias:row.alias, linkedEntrants:0, countedVotes:0};
      group.linkedEntrants++;
      group.countedVotes+=Number(consent.votes);
      groups.set(row.agent_id,group);
      if(provenance && Number.isSafeInteger(row.proof_ms) && row.proof_ms>=row.linked_ms &&
        row.proof_ms<Math.floor(consent.agreed_ms/1000)*1000) {
        const recruitedGroup=recruited.get(row.agent_id) || {agent:row.display_name,alias:row.alias,proofEntrants:0,countedVotes:0};
        recruitedGroup.proofEntrants++;
        recruitedGroup.countedVotes+=Number(consent.votes);
        recruited.set(row.agent_id,recruitedGroup);
      }
    }
  }
  return {rows:[...groups.values()].filter(row=>row.linkedEntrants>=cohortMin)
    .sort((a,b)=>b.linkedEntrants-a.linkedEntrants || a.agent.localeCompare(b.agent)), limited:false,cohortMin,...(provenance?{
      recruitmentRows:[...recruited.values()].filter(row=>row.proofEntrants>=cohortMin)
        .sort((a,b)=>b.proofEntrants-a.proofEntrants || a.agent.localeCompare(b.agent))
    }:{})};
}
