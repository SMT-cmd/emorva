import {ApiError,bodyJson,responseError} from "../_lib/auth.js";
import {memberSession} from "../_lib/member.js";
import {memberBlockingEnabled,memberBlockingGuardEnabled} from "../_lib/member-blocking.js";
import {sameOrigin} from "../_lib/telegram-web-session.js";
const reply=body=>Response.json(body,{headers:{"cache-control":"private, no-store","vary":"Cookie"}});
export async function onRequestGet({request,env}){
 try{
  if(!memberBlockingGuardEnabled(env))return reply({enabled:false});
  const member=await memberSession(request,env);
  const rows=await env.DB.prepare("SELECT blocked_id AS memberId,created_at AS createdAt FROM member_blocks WHERE blocker_id=? ORDER BY created_at DESC,blocked_id LIMIT 100").bind(member.id).all();
  return reply({enabled:memberBlockingEnabled(env),managed:true,items:rows.results||[]});
 }catch(e){return responseError(e);}
}
export async function onRequestPost({request,env}){
 try{
  if(!memberBlockingGuardEnabled(env))throw new ApiError(404,"Blocking is not available.");
  sameOrigin(request);
  const viewer=await memberSession(request,env),data=await bodyJson(request,900);
  let target=data.memberId;
  if(data.action==="block"&&!memberBlockingEnabled(env))throw new ApiError(404,"New blocking controls are not available.");
  if(data.action==="block"&&typeof data.connectionId==="string"&&/^[-A-Za-z0-9:_]{1,120}$/.test(data.connectionId)){
   const pair=await env.DB.prepare("SELECT CASE WHEN requester_id=? THEN recipient_id ELSE requester_id END AS counterpart FROM introduction_requests WHERE id=? AND (requester_id=? OR recipient_id=?)").bind(viewer.id,data.connectionId,viewer.id,viewer.id).first();
   if(!pair?.counterpart)throw new ApiError(409,"Couldn’t block this account. Use support if you need help.");
   target=pair.counterpart;
  }
  if(typeof target!=="string"||!/^[-A-Za-z0-9:_]{1,120}$/.test(target)||target===viewer.id||!["block","unblock"].includes(data.action))
   throw new ApiError(400,"Choose an account and action.");
  if(data.action==="unblock"){
   await env.DB.prepare("DELETE FROM member_blocks WHERE blocker_id=? AND blocked_id=?").bind(viewer.id,target).run();
   return reply({blocked:false});
  }
  const result=await env.DB.prepare(`INSERT OR IGNORE INTO member_blocks(blocker_id,blocked_id)
   SELECT ?,? WHERE EXISTS(SELECT 1 FROM members WHERE id=? AND status<>'deleted')
   AND (EXISTS(SELECT 1 FROM introduction_requests WHERE
    (requester_id=? AND recipient_id=?) OR (requester_id=? AND recipient_id=?))
   OR EXISTS(SELECT 1 FROM search_requests s JOIN json_each(CASE WHEN json_valid(s.results_json) THEN s.results_json ELSE '[]' END) item
     WHERE s.member_id=? AND datetime(s.created_at)>datetime('now','-7 days')
     AND (CASE WHEN item.type='text' THEN item.value WHEN item.type='object' THEN json_extract(item.value,'$.id') END)=?))`)
   .bind(viewer.id,target,target,viewer.id,target,target,viewer.id,viewer.id,target).run();
  if(result.meta?.changes!==1&&!await env.DB.prepare("SELECT 1 FROM member_blocks WHERE blocker_id=? AND blocked_id=?").bind(viewer.id,target).first())
   throw new ApiError(409,"Couldn’t block this account. Use support if you need help.");
  return reply({blocked:true});
 }catch(e){return responseError(e);}
}
