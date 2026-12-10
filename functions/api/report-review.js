import {ApiError,bodyJson,responseError} from "../_lib/auth.js";
import {getFounder} from "../_lib/founder-signin.js";
import {getTelegramFounder,sameOrigin} from "../_lib/telegram-web-session.js";

async function operator(request,env){
 if(env.MEMBER_REPORTS_ENABLED!=="true"||env.REPORT_REVIEW_ENABLED!=="true")throw new ApiError(404,"Report review is unavailable.");
 const founder=env.FOUNDER_TELEGRAM_SIGNIN_ENABLED==="true"?await getTelegramFounder(request,env):await getFounder(request,env);
 if(!founder?.memberId)throw new ApiError(403,"Report review is unavailable.");
 return founder.memberId;
}
const reply=x=>Response.json(x,{headers:{"cache-control":"private, no-store"}});
export async function onRequestGet({request,env}){
 try{
  await operator(request,env);
  const items=await env.DB.prepare("SELECT id,reported_member_id AS subject,kind,created_at AS createdAt FROM reports WHERE state='open' ORDER BY created_at,id LIMIT 50").bind().all();
  return reply({items:items.results||[]});
 }catch(e){return responseError(e);}
}
export async function onRequestPost({request,env}){
 try{
  sameOrigin(request);
  const reviewer=await operator(request,env);
  const d=await bodyJson(request,1000);
  if(typeof d.id!=="string"||!/^[a-zA-Z0-9-]{1,90}$/.test(d.id)||!["reviewed_no_action","handled_separately"].includes(d.outcome))throw new ApiError(400,"Choose an outcome after reviewing the report.");
  const batch=await env.DB.batch([
   env.DB.prepare("INSERT INTO admin_audit(id,actor,action,subject) SELECT ?,?,?,id FROM reports WHERE id=? AND state='open' AND reporter_id IS NOT ?").bind(crypto.randomUUID(),reviewer,"report:"+d.outcome,d.id,reviewer),
   env.DB.prepare("UPDATE reports SET state='closed' WHERE id=? AND state='open' AND reporter_id IS NOT ?").bind(d.id,reviewer)
  ]);
  if(batch[0]?.meta?.changes!==1||batch[1]?.meta?.changes!==1)throw new ApiError(409,"This report is no longer open or needs another reviewer.");
  return reply({closed:true});
 }catch(e){return responseError(e);}
}
