import {ApiError,bodyJson} from "../_lib/auth.js";
import {sameOrigin} from "../_lib/telegram-web-session.js";
import {authorizedReviewer,failure,reply,reviewer} from "../_lib/member-support.js";

export async function onRequestGet({request,env}){
 try{
  const id=await reviewer(request,env);
  const {results}=await env.DB.prepare("SELECT id,member_id AS memberId,kind,created_at AS createdAt FROM member_support_requests WHERE state='open' AND member_id<>? AND "+authorizedReviewer+" ORDER BY CASE kind WHEN 'safety_help' THEN 0 ELSE 1 END,created_at,id LIMIT 50").bind(id,id).all();
  return reply({items:results||[]});
 }catch(error){return failure(error);}
}
export async function onRequestPost({request,env}){
 try{
  sameOrigin(request);
  const id=await reviewer(request,env);
  const body=await bodyJson(request,500);
  if(typeof body.id!=="string"||!/^[0-9a-f-]{36}$/.test(body.id)||body.handled!==true||Object.keys(body).length!==2)throw new ApiError(400,"Confirm the request has been handled before closing it.");
  const condition=" WHERE id=? AND state='open' AND member_id<>? AND "+authorizedReviewer;
  const changes=await env.DB.batch([
   env.DB.prepare("INSERT INTO admin_audit(id,actor,action,subject) SELECT ?,?,'support:closed',id FROM member_support_requests"+condition).bind(crypto.randomUUID(),id,body.id,id,id),
   env.DB.prepare("UPDATE member_support_requests SET state='closed',closed_at=datetime('now')"+condition).bind(body.id,id,id),
  ]);
  if(changes.some(result=>result.meta?.changes!==1))throw new ApiError(409,"This request is no longer open or needs another reviewer.");
  return reply({closed:true});
 }catch(error){return failure(error);}
}
