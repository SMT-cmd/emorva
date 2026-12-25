import {scopedConnection} from "./agent-network.js";
import {ApiError} from "./auth.js";
import {introExchangeEnabled,validIntroId} from "./intro-exchange.js";
import {introductionContactsEnabled} from "./introduction-contacts.js";

export const directConnectionsEnabled=env=>env.EMORVA_DIRECT_CONNECTIONS_ENABLED==="true";
export const directFounderReady=env=>env.EMORVA_DIRECT_FOUNDER_SCHEMA==="ready";
export const directFounderEligible=member=>`EXISTS(SELECT 1 FROM staged_intro_direct_founder_entitlements e
 JOIN email_member_identities v ON v.member_id=e.member_id AND v.provider_subject=e.provider_subject
 JOIN staged_founder_roles f ON f.member_id=e.approved_by
 JOIN members m ON m.id=e.member_id AND m.status='active' AND m.adult_assurance_status='passed'
 WHERE e.member_id=${member} AND e.revoked_at IS NULL)`;

export async function isDirectConnectionFounder(env,memberId){
 if(!directConnectionsEnabled(env))return false;
 if(!directFounderReady(env))throw new ApiError(503,"Direct connections are not yet configured.");
 const row=await env.DB.prepare("SELECT "+directFounderEligible("?")+" AS eligible").bind(memberId).first();
 return row?.eligible===1;
}
const unavailable=()=>new ApiError(409,"This complimentary connection is not ready. Both people must agree and save their contact choices.");
export async function completeDirectFounderConnection(env,memberId,id){
 if(!directConnectionsEnabled(env)||!directFounderReady(env)||!introExchangeEnabled(env)||!introductionContactsEnabled(env))
  throw new ApiError(404,"Complimentary connection is unavailable.");
 if(!validIntroId(id))throw new ApiError(400,"Choose a valid connection.");
 if(!await isDirectConnectionFounder(env,memberId))throw new ApiError(403,"This account does not have a complimentary connection entitlement.");
 const read=()=>env.DB.prepare("SELECT r.connection_id AS id,i.state FROM staged_intro_direct_founder_releases r JOIN introduction_requests i ON i.id=r.connection_id WHERE r.connection_id=? AND r.payer_id=?").bind(id,memberId).first();
 const prior=await read();
 if(prior?.state==="completed")return {state:"completed",founderComplimentary:true,replayed:true};
 if(!await scopedConnection(env,id,memberId))throw unavailable();
 try{
  const created=await env.DB.prepare("INSERT INTO staged_intro_direct_founder_releases(connection_id,payer_id) SELECT q.id,q.requester_id FROM staged_intro_build_wave_eligible q WHERE q.id=? AND q.requester_id=? AND "+directFounderEligible("q.requester_id")+" ON CONFLICT(connection_id) DO NOTHING").bind(id,memberId).run();
  const saved=await read();
  if(saved?.state!=="completed")throw unavailable();
  return {state:"completed",founderComplimentary:true,replayed:created.meta?.changes!==1};
 }catch(error){
  const saved=await read();
  if(saved?.state==="completed")return {state:"completed",founderComplimentary:true,replayed:true};
  if(error instanceof ApiError)throw error;
  if(/founder introduction unavailable|no parallel introduction|invalid complimentary/i.test(String(error)))throw unavailable();
  throw new ApiError(503,"This complimentary connection could not be verified. Refresh your requests.");
 }
}
