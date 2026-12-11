import {ApiError,bodyJson} from "../_lib/auth.js";
import {sameOrigin} from "../_lib/telegram-web-session.js";
import {activeMember,enabled,failure,member,otherReviewer,reply,supportKinds,supportSchemaReady} from "../_lib/member-support.js";
const fields="id,kind,state,created_at AS createdAt,closed_at AS closedAt,outcome";

export async function onRequestGet({request,env}){
 try{
  if(!enabled(env)||!await supportSchemaReady(env))return reply({enabled:false});
  const id=await member(request,env);
  const [{results},queue]=await Promise.all([
   env.DB.prepare("SELECT "+fields+" FROM member_support_requests WHERE member_id=? AND "+activeMember+" ORDER BY CASE WHEN state='open' THEN 0 ELSE 1 END,coalesce(closed_at,created_at) DESC,id LIMIT 30").bind(id,id).all(),
   env.DB.prepare("SELECT "+otherReviewer+" AND "+activeMember+" AS ready").bind(id,id).first(),
  ]);
  return reply({enabled:true,intakeOpen:queue?.ready===1,items:results||[]});
 }catch(error){return failure(error);}
}
export async function onRequestPost({request,env}){
 try{
  sameOrigin(request);
  const id=await member(request,env);
  if(!await supportSchemaReady(env))throw new ApiError(404,"Support requests are unavailable.");
  const body=await bodyJson(request,500);
  if(Object.keys(body).length!==1||!supportKinds.has(body.kind))throw new ApiError(400,"Choose a support topic.");
  await env.DB.prepare(`INSERT INTO member_support_requests(id,member_id,kind)
    SELECT ?,?,? WHERE ${activeMember} AND ${otherReviewer}
    AND (SELECT count(*) FROM member_support_requests WHERE member_id=? AND created_at>datetime('now','-1 day'))<10
    ON CONFLICT(member_id,kind) WHERE state='open' DO NOTHING`).bind(crypto.randomUUID(),id,body.kind,id,id,id).run();
  const item=await env.DB.prepare("SELECT "+fields+" FROM member_support_requests WHERE member_id=? AND kind=? AND state='open' AND "+activeMember).bind(id,body.kind,id).first();
  if(!item){
   const queue=await env.DB.prepare("SELECT "+otherReviewer+" AS ready").bind(id).first();
   if(queue?.ready!==1)throw new ApiError(503,"New support requests are temporarily unavailable.");
   throw new ApiError(409,"The request could not be recorded. Try again later.");
  }
  return reply({item});
 }catch(error){return failure(error);}
}
