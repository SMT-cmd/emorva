import {memberBlockingGuardEnabled} from "../_lib/member-blocking.js";
import {ApiError,bodyJson,responseError} from "../_lib/auth.js";
import {memberSession} from "../_lib/member.js";
import {sameOrigin} from "../_lib/telegram-web-session.js";

const kinds=new Set(["unwanted_contact","misleading_profile","unsafe_behavior","other"]);
const validId=value=>typeof value==="string"&&/^[A-Za-z0-9:_-]{1,120}$/.test(value);
const publicResult=()=>Response.json({received:true},{headers:{"cache-control":"no-store"}});
export async function onRequestPost({request,env}){
 try{
  if(env.MEMBER_REPORTS_ENABLED!=="true"||env.REPORT_REVIEW_ENABLED!=="true")throw new ApiError(404,"Reporting is not open yet.");
  sameOrigin(request);
  const member=await memberSession(request,env);
  const {memberId,connectionId,kind}=await bodyJson(request,1500);
  if(!kinds.has(kind)||validId(memberId)===validId(connectionId)||memberId===member.id)
   throw new ApiError(400,"Choose a reason and a connection to report.");
  const peer=validId(connectionId)?await env.DB.prepare(`SELECT CASE WHEN requester_id=? THEN recipient_id ELSE requester_id END member_id
   FROM introduction_requests WHERE id=? AND (requester_id=? OR recipient_id=?)`).bind(member.id,connectionId,member.id,member.id).first():null;
  const target=validId(connectionId)?peer?.member_id:memberId;
  if(!target)throw new ApiError(409,"This report could not be accepted. Use support if you still need help.");
  // Allow reporting only against an established connection or a recent offered discovery result.
  // No profile content or free-form personal information is accepted by this endpoint.
  const blockedHistory=memberBlockingGuardEnabled(env)?" OR EXISTS(SELECT 1 FROM member_blocks WHERE blocker_id=? AND blocked_id=?)":"";
  const changed=await env.DB.prepare(`INSERT INTO reports(id,reporter_id,reported_member_id,kind)
    SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM members WHERE id=? AND status<>'deleted')
    AND (EXISTS(SELECT 1 FROM introduction_requests i WHERE
      (i.requester_id=? AND i.recipient_id=?) OR (i.recipient_id=? AND i.requester_id=?))
    OR EXISTS(SELECT 1 FROM search_requests s JOIN json_each(CASE WHEN json_valid(s.results_json) THEN s.results_json ELSE '[]' END) item
      WHERE s.member_id=? AND datetime(s.created_at)>datetime('now','-7 days')
      AND (CASE WHEN item.type='text' THEN item.value WHEN item.type='object' THEN json_extract(item.value,'$.id') END)=?)${blockedHistory})
    AND NOT EXISTS(SELECT 1 FROM reports WHERE reporter_id=? AND reported_member_id=? AND kind=? AND state='open')
    AND (SELECT count(*) FROM reports WHERE reporter_id=? AND datetime(created_at)>datetime('now','-1 days'))<10`)
   .bind(crypto.randomUUID(),member.id,target,kind,target,
    member.id,target,member.id,target,member.id,target,
    ...(blockedHistory?[member.id,target]:[]),member.id,target,kind,member.id).run();
  if(changed.meta?.changes!==1){
   const prior=await env.DB.prepare("SELECT id FROM reports WHERE reporter_id=? AND reported_member_id=? AND kind=? AND state='open'").bind(member.id,target,kind).first();
   if(!prior)throw new ApiError(409,"This report could not be accepted. Use support if you still need help.");
  }
  return publicResult();
 }catch(e){return responseError(e);}
}
export function onRequestGet({env}){
 return Response.json({enabled:env.MEMBER_REPORTS_ENABLED==="true"&&env.REPORT_REVIEW_ENABLED==="true"},{headers:{"cache-control":"no-store"}});
}
