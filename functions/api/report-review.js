import {ApiError,bodyJson,responseError} from "../_lib/auth.js";
import {requireOperator} from "../_lib/operations-access.js";
import {sameOrigin} from "../_lib/telegram-web-session.js";

const grant="EXISTS (SELECT 1 FROM staged_operations_roles o JOIN members m ON m.id=o.member_id WHERE o.member_id=? AND o.role='trust_safety' AND o.revoked_at IS NULL AND m.status='active')";
const notInvolved="reporter_id IS NOT ? AND reported_member_id IS NOT ?";
async function operator(request,env){
 if(env.MEMBER_REPORTS_ENABLED!=="true"||env.REPORT_REVIEW_ENABLED!=="true")throw new ApiError(404,"Report review is unavailable.");
 const site=request.headers.get("sec-fetch-site");
 if(site&&site!=="same-origin"&&site!=="none")throw new ApiError(403,"Open the reviewer workspace directly.");
 const {memberId}=await requireOperator(request,env,"trust_safety");
 return memberId;
}
const reply=x=>Response.json(x,{headers:{"cache-control":"private, no-store","cross-origin-resource-policy":"same-origin","referrer-policy":"no-referrer"}});
export async function onRequestGet({request,env}){
 try{
  const reviewer=await operator(request,env);
  const items=await env.DB.prepare("SELECT id,reported_member_id AS subject,kind,created_at AS createdAt FROM reports WHERE state='open' AND "+notInvolved+" AND "+grant+" ORDER BY created_at,id LIMIT 50").bind(reviewer,reviewer,reviewer).all();
  return reply({items:items.results||[]});
 }catch(e){return responseError(e);}
}
export async function onRequestPost({request,env}){
 try{
  sameOrigin(request);
  const reviewer=await operator(request,env);
  const d=await bodyJson(request,1000);
  if(typeof d.id!=="string"||!/^[a-zA-Z0-9-]{1,90}$/.test(d.id)||!["reviewed_no_action","handled_separately"].includes(d.outcome))throw new ApiError(400,"Choose an outcome after reviewing the report.");
  const condition=" WHERE id=? AND state='open' AND "+notInvolved+" AND "+grant;
  const batch=await env.DB.batch([
   env.DB.prepare("INSERT INTO admin_audit(id,actor,action,subject) SELECT ?,?,?,id FROM reports"+condition).bind(crypto.randomUUID(),reviewer,"report:"+d.outcome,d.id,reviewer,reviewer,reviewer),
   env.DB.prepare("UPDATE reports SET state='closed'"+condition).bind(d.id,reviewer,reviewer,reviewer)
  ]);
  if(batch[0]?.meta?.changes!==1||batch[1]?.meta?.changes!==1)throw new ApiError(409,"This report is no longer open or needs another reviewer.");
  return reply({closed:true});
 }catch(e){return responseError(e);}
}
