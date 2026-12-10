import {interactionOpenSql,memberBlockingGuardEnabled,unblockedPairSql} from "../_lib/member-blocking.js";
import {memberSession,requireAssured} from "../_lib/member.js";
import {bodyJson,ApiError,responseError} from "../_lib/auth.js";
import {notifyMember} from "../_lib/notifications.js";
import {requireWebsiteConnectionGuards,requireWebsiteOrigin,websiteConnectionsTracked,websiteRow} from "../_lib/website-connections.js";
const reply=x=>Response.json(x,{headers:{"cache-control":"no-store"}});
export async function onRequestPost({request,env}){
 try{
  requireWebsiteOrigin(request);
  const m=await memberSession(request,env);requireAssured(m);
  const data=await bodyJson(request),id=String(data.id||""),action=String(data.action||"");
  if(!/^[a-f0-9-]{36}$/.test(id)||!["accept","decline","cancel"].includes(action))throw new ApiError(400,"Invalid introduction decision.");
  const blocking=memberBlockingGuardEnabled(env);
  const tracked=websiteConnectionsTracked(env);
  if(tracked)requireWebsiteConnectionGuards(env);
  const legacyOnly=tracked?" AND NOT "+websiteRow("introduction_requests"):"";
  const gate=interactionOpenSql(blocking,"introduction_requests.id")+" AND "+unblockedPairSql(blocking,"introduction_requests.requester_id","introduction_requests.recipient_id")+legacyOnly;
  const r=await env.DB.prepare("SELECT * FROM introduction_requests WHERE id=? AND (requester_id=? OR recipient_id=?) AND "+gate).bind(id,m.id,m.id).first();
  if(!r)throw new ApiError(404,"Introduction not found.");
  if(new Date(r.expires_at).getTime()<=Date.now())throw new ApiError(409,"This request has expired.");
  if(action==="accept" && r.recipient_id!==m.id)throw new ApiError(403,"Only the invited person can accept.");
  if(action==="decline" && r.recipient_id!==m.id)throw new ApiError(403,"Only the invited person can decline.");
  if(action==="cancel" && r.requester_id!==m.id)throw new ApiError(403,"Only the requester can cancel.");
  const next=action==="accept"?"pending_payment":action==="decline"?"declined":"cancelled";
  if(!["requested"].includes(r.state)){
   if(r.state===next)return reply({ok:true,state:r.state,replayed:true});
   throw new ApiError(409,"This request can no longer be changed.");
  }
  if(action==="accept"){
   const recipient=await env.DB.prepare("SELECT id FROM members WHERE id=? AND status='active' AND adult_assurance_status='passed'").bind(r.requester_id).first();
   if(!recipient)throw new ApiError(409,"The requester cannot receive introductions.");
  }
  const update=await env.DB.prepare("UPDATE introduction_requests SET state=?,recipient_approved_at=CASE WHEN ?='accept' THEN datetime('now') ELSE recipient_approved_at END WHERE id=? AND state='requested' AND julianday(expires_at)>julianday('now') AND (?<>'accept' OR (requester_approved_at IS NOT NULL AND EXISTS (SELECT 1 FROM members WHERE id=requester_id AND status='active' AND adult_assurance_status='passed') AND EXISTS (SELECT 1 FROM members WHERE id=recipient_id AND status='active' AND adult_assurance_status='passed'))) AND "+gate).bind(next,action,id,action).run();
  if(Number(update.meta?.changes)!==1)throw new ApiError(409,"The introduction was already updated.");
  const peer=r.requester_id===m.id?r.recipient_id:r.requester_id;
  await notifyMember(env,peer,action==="accept"?"Your Emorva introduction request was accepted. Contact sharing remains locked until settlement and explicit permission.":action==="decline"?"An Emorva introduction request was declined.":"An Emorva introduction request was cancelled.",{fromMemberId:m.id,interactionId:id});
  return reply({ok:true,state:next,contactsShared:false,creditsDebited:0});
 }catch(e){return responseError(e)}
}
