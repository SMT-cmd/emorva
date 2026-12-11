import {ApiError,bodyJson} from "../_lib/auth.js";
import {sameOrigin} from "../_lib/telegram-web-session.js";
import {activeMember,enabled,failure,member,reply,supportKinds} from "../_lib/member-support.js";
const fields="id,kind,state,created_at AS createdAt,closed_at AS closedAt,outcome";

export async function onRequestGet({request,env}){
 try{
  if(!enabled(env))return reply({enabled:false});
  const id=await member(request,env);
  const {results}=await env.DB.prepare("SELECT "+fields+" FROM member_support_requests WHERE member_id=? AND "+activeMember+" ORDER BY CASE WHEN state='open' THEN 0 ELSE 1 END,coalesce(closed_at,created_at) DESC,id LIMIT 30").bind(id,id).all();
  return reply({enabled:true,items:results||[]});
 }catch(error){return failure(error);}
}
export async function onRequestPost({request,env}){
 try{
  sameOrigin(request);
  const id=await member(request,env);
  const body=await bodyJson(request,500);
  if(Object.keys(body).length!==1||!supportKinds.has(body.kind))throw new ApiError(400,"Choose a support topic.");
  await env.DB.prepare(`INSERT INTO member_support_requests(id,member_id,kind)
    SELECT ?,?,? WHERE ${activeMember}
    AND (SELECT count(*) FROM member_support_requests WHERE member_id=? AND created_at>datetime('now','-1 day'))<10
    ON CONFLICT(member_id,kind) WHERE state='open' DO NOTHING`).bind(crypto.randomUUID(),id,body.kind,id,id).run();
  const item=await env.DB.prepare("SELECT "+fields+" FROM member_support_requests WHERE member_id=? AND kind=? AND state='open' AND "+activeMember).bind(id,body.kind,id).first();
  if(!item)throw new ApiError(409,"The request could not be recorded. Try again later.");
  return reply({item});
 }catch(error){return failure(error);}
}
