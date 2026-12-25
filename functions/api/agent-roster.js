import {agentReleaseEnv} from "../_lib/agent-release-config.js";
import {ApiError,bodyJson,responseError} from "../_lib/auth.js";
import {sameOrigin} from "../_lib/telegram-web-session.js";
import {getWebsiteMember} from "../_lib/website-member.js";
import {createAgentRoster,rosterEnabled} from "../_lib/agent-roster.js";
const headers={"cache-control":"private, no-store, max-age=0","vary":"Cookie","referrer-policy":"no-referrer","cross-origin-resource-policy":"same-origin","x-robots-tag":"noindex, nofollow"};
const reply=data=>Response.json(data,{headers});
const failed=e=>{const response=responseError(e);for(const [k,v] of Object.entries(headers))response.headers.set(k,v);return response;};
async function principal(request,env){
 if(agentReleaseEnv(env,"EMORVA_AGENT_ROSTER_SCHEMA")!=="ready")throw new ApiError(404,"Roster sharing is unavailable.");
 if(request.headers.has("authorization"))throw new ApiError(401,"Sign in on the website.");
 const member=await getWebsiteMember(request,env);
 if(!member?.id)throw new ApiError(401,"Sign in on the website.");
 return member.id;
}
export async function onRequestGet({request,env}){
 try{
  const id=await principal(request,env),service=createAgentRoster(env),params=new URL(request.url).searchParams;
  if(params.get("view")==="agent"){
   if(!rosterEnabled(env))throw new ApiError(404,"Roster sharing is unavailable.");
   const page=params.get("page")??"0";
   if(!/^\d{1,6}$/.test(page))throw new ApiError(400,"Choose a valid page.");
   return reply(await service.roster(id,Number(page)));
  }
  if(!rosterEnabled(env))return reply({eligible:false,shared:false,stored:!!(await env.DB.prepare("SELECT 1 FROM staged_agent_roster_consents WHERE member_id=?").bind(id).first()),agentName:null,label:null});
  return reply(await service.consentStatus(id));
 }catch(e){return failed(e);}
}
export async function onRequestPost({request,env}){
 try{
  const id=await principal(request,env);sameOrigin(request);const data=await bodyJson(request,350),service=createAgentRoster(env);
  if(data.action==="withdraw"&&Object.keys(data).length===1)return reply(await service.withdraw(id));
  if(data.action==="share"&&Object.keys(data).length===3&&rosterEnabled(env))return reply(await service.share(id,data.label,data.consent));
  throw new ApiError(400,"Choose a roster sharing action.");
 }catch(e){return failed(e);}
}
