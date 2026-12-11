import {ApiError,bodyJson} from "../_lib/auth.js";
import {sameOrigin} from "../_lib/telegram-web-session.js";
import {supportOutcomes} from "../../shared/support-outcomes.ts";
import {authorizedReviewer,failure,reply,reviewer,supportSchemaReady} from "../_lib/member-support.js";

export async function onRequestGet({request,env}){
 try{
  const id=await reviewer(request,env);
  if(!await supportSchemaReady(env))throw new ApiError(404,"Support requests are unavailable.");
  const {results}=await env.DB.prepare("SELECT id,member_id AS memberId,kind,created_at AS createdAt FROM member_support_requests WHERE state='open' AND member_id<>? AND "+authorizedReviewer+" ORDER BY CASE kind WHEN 'safety_help' THEN 0 ELSE 1 END,created_at,id LIMIT 50").bind(id,id).all();
  return reply({items:results||[]});
 }catch(error){return failure(error);}
}
export async function onRequestPost({request,env}){
 try{
  sameOrigin(request);
  const id=await reviewer(request,env);
  if(!await supportSchemaReady(env))throw new ApiError(404,"Support requests are unavailable.");
  const body=await bodyJson(request,500);
  if(typeof body.id!=="string"||!/^[0-9a-f-]{36}$/.test(body.id)||body.handled!==true
   ||typeof body.outcome!=="string"||!Object.hasOwn(supportOutcomes,body.outcome)||Object.keys(body).length!==3)
   throw new ApiError(400,"Choose an outcome and confirm before closing the request.");
  const kinds=supportOutcomes[body.outcome].kinds;
  const condition=" WHERE id=? AND state='open' AND member_id<>? AND kind IN ("+kinds.map(()=>"?").join(",")+") AND "+authorizedReviewer;
  const scoped=[body.id,id,...kinds,id];
  const changes=await env.DB.batch([
   env.DB.prepare("INSERT INTO admin_audit(id,actor,action,subject) SELECT ?,?,?,id FROM member_support_requests"+condition).bind(crypto.randomUUID(),id,"support:closed:"+body.outcome,...scoped),
   env.DB.prepare("UPDATE member_support_requests SET state='closed',closed_at=datetime('now'),outcome=?"+condition).bind(body.outcome,...scoped),
  ]);
  if(changes.some(result=>result.meta?.changes!==1))throw new ApiError(409,"This request is not open for that outcome or needs another reviewer.");
  return reply({closed:true,outcome:body.outcome});
 }catch(error){return failure(error);}
}
