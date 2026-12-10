import {interactionOpenSql,memberBlockingGuardEnabled,unblockedPairSql} from "../_lib/member-blocking.js";
import {memberSession,requireAssured} from "../_lib/member.js";
import {bodyJson,ApiError,responseError} from "../_lib/auth.js";

const idPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export const decisionSql={
 withdraw:"UPDATE introduction_requests SET state='cancelled' WHERE id=? AND recipient_id=? AND state='both_accepted' AND julianday(expires_at)>julianday('now')",
 accept:"UPDATE introduction_requests SET state='both_accepted',recipient_approved_at=datetime('now') WHERE id=? AND recipient_id=? AND state='requested' AND requester_approved_at IS NOT NULL AND julianday(expires_at)>julianday('now') AND EXISTS (SELECT 1 FROM members m WHERE m.id=requester_id AND m.status='active' AND m.adult_assurance_status='passed') AND EXISTS (SELECT 1 FROM members m WHERE m.id=recipient_id AND m.status='active' AND m.adult_assurance_status='passed')",
 decline:"UPDATE introduction_requests SET state='declined' WHERE id=? AND recipient_id=? AND state='requested' AND julianday(expires_at)>julianday('now')",
 cancel:"UPDATE introduction_requests SET state='cancelled' WHERE id=? AND requester_id=? AND state IN ('requested','both_accepted') AND julianday(expires_at)>julianday('now')"
};
const nextState={accept:"both_accepted",decline:"declined",cancel:"cancelled",withdraw:"cancelled"};

export async function onRequestPost({request,env}){
 try{
  const member=await memberSession(request,env);
  requireAssured(member);
  const {id,decision}=await bodyJson(request);
  if(typeof id!=="string"||!idPattern.test(id)||typeof decision!=="string"||!Object.hasOwn(decisionSql,decision))
    throw new ApiError(400,"Choose a valid action for an introduction.");
  const blocking=memberBlockingGuardEnabled(env);
  const gate=interactionOpenSql(blocking,"introduction_requests.id")+" AND "+unblockedPairSql(blocking,"introduction_requests.requester_id","introduction_requests.recipient_id");
  const result=await env.DB.prepare(decisionSql[decision]+" AND "+gate).bind(id,member.id).run();
  if(result.meta?.changes!==1)
    throw new ApiError(409,"This request has expired, changed or is not available to this account.");
  return Response.json({ok:true,state:nextState[decision],paymentEnabled:false,contactShared:false},{headers:{"cache-control":"no-store"}});
 }catch(e){return responseError(e);}
}
