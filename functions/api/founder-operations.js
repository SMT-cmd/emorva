import {ApiError,bodyJson,responseError} from "../_lib/auth.js";
import {getFounder} from "../_lib/founder-signin.js";
import {getTelegramFounder,sameOrigin} from "../_lib/telegram-web-session.js";
import {ROLES,operationsEnabled} from "../_lib/operations-access.js";
const reply=x=>Response.json(x,{headers:{"cache-control":"private, no-store","vary":"Cookie"}});
async function founder(request,env){
 if(!operationsEnabled(env))throw new ApiError(404,"Staff operations are not available.");
 if(request.headers.has("authorization"))throw new ApiError(403,"Founder access required.");
 const role=env.FOUNDER_TELEGRAM_SIGNIN_ENABLED==="true"?await getTelegramFounder(request,env):await getFounder(request,env);
 if(!role?.memberId)throw new ApiError(403,"Founder access required.");
 return role.memberId;
}
export async function onRequestGet({request,env}){
 try{
  await founder(request,env);
  const rows=await env.DB.prepare("SELECT member_id AS memberId,role,granted_at AS grantedAt,revoked_at AS revokedAt FROM staged_operations_roles ORDER BY granted_at DESC,member_id LIMIT 100").bind().all();
  return reply({items:rows.results||[]});
 }catch(e){return responseError(e);}
}
export async function onRequestPost({request,env}){
 try{
  sameOrigin(request);
  const actor=await founder(request,env);
  const {memberId,role,action}=await bodyJson(request,1000);
  if(typeof memberId!=="string"||!/^[-A-Za-z0-9:_]{1,120}$/.test(memberId)||!ROLES.has(role)||!["grant","revoke"].includes(action)||memberId===actor)throw new ApiError(400,"Choose a staff account and role. Founders cannot grant themselves staff privileges.");
  let finished;
  if(action==="grant"){
   finished=await env.DB.prepare(`INSERT INTO staged_operations_roles(member_id,role,granted_by)
    SELECT m.id,?,? FROM members m WHERE m.id=? AND m.status='active' AND NOT EXISTS(SELECT 1 FROM staged_founder_roles f WHERE f.member_id=m.id)
    ON CONFLICT(member_id,role) DO UPDATE SET granted_by=excluded.granted_by,granted_at=unixepoch(),revoked_at=NULL,revoked_by=NULL
    WHERE staged_operations_roles.revoked_at IS NOT NULL`).bind(role,actor,memberId).run();
  }else{
   finished=await env.DB.prepare("UPDATE staged_operations_roles SET revoked_at=unixepoch(),revoked_by=? WHERE member_id=? AND role=? AND revoked_at IS NULL").bind(actor,memberId,role).run();
  }
  if(finished.meta?.changes!==1)throw new ApiError(409,"No role was changed. Check the account status and existing access.");
  return reply({changed:true});
 }catch(e){return responseError(e);}
}
