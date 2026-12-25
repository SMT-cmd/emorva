import {agentReleaseEnv} from "../_lib/agent-release-config.js";
import { ApiError, bodyJson, responseError } from "../_lib/auth.js";
import { getWebsiteMember } from "../_lib/website-member.js";
import { sameOrigin } from "../_lib/telegram-web-session.js";
const headers={"cache-control":"private, no-store","vary":"Cookie","referrer-policy":"no-referrer"};
const reply=data=>Response.json(data,{headers});
async function principal(request,env){
 if(request.headers.has("authorization"))throw new ApiError(401,"Sign in on the website.");
 const member=await getWebsiteMember(request,env);
 if(!member)throw new ApiError(401,"Sign in on the website.");
 return member;
}
export async function onRequestGet({request,env}){
 try{
  const member=await principal(request,env);
  if(agentReleaseEnv(env,"AGENT_SIGNUP_PROVENANCE_SCHEMA")!=="ready")return reply({recorded:false});
  const row=await env.DB.prepare("SELECT 1 AS recorded FROM agent_signup_provenance WHERE member_id=?").bind(member.id).first();
  return reply({recorded:!!row});
 }catch(e){const r=responseError(e);Object.entries(headers).forEach(([k,v])=>r.headers.set(k,v));return r;}
}
export async function onRequestPost({request,env}){
 try{
  sameOrigin(request);
  const member=await principal(request,env);
  const body=await bodyJson(request,200);
  if(Object.keys(body).length!==1 || body.action!=="withdraw")throw new ApiError(400,"Choose to delete your optional signup-link record.");
  if(agentReleaseEnv(env,"AGENT_SIGNUP_PROVENANCE_SCHEMA")==="ready")
    await env.DB.prepare("DELETE FROM agent_signup_provenance WHERE member_id=?").bind(member.id).run();
  return reply({recorded:false});
 }catch(e){const r=responseError(e);Object.entries(headers).forEach(([k,v])=>r.headers.set(k,v));return r;}
}
