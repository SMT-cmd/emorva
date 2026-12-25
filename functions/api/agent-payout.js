import {ApiError,bodyJson,responseError} from "../_lib/auth.js";
import {sameOrigin} from "../_lib/telegram-web-session.js";
import {getWebsiteMember} from "../_lib/website-member.js";
import {founderAccess} from "../_lib/founder-access.js";
import {agentBindingReady,agentBindingService,payoutRecruiterReady,payoutProvisionEnabled} from "../_lib/paystack-agent-bindings.js";
const headers={"cache-control":"private, no-store, max-age=0","vary":"Cookie","referrer-policy":"no-referrer","cross-origin-resource-policy":"same-origin"};
const reply=d=>Response.json(d,{headers});
const failed=e=>{const response=responseError(e);for(const [k,v] of Object.entries(headers))response.headers.set(k,v);return response;};
async function principal(request,env){
 if(!agentBindingReady(env)||env.EMORVA_PAYSTACK_AGENT_ONBOARDING!=="enabled")throw new ApiError(404,"Agent payout onboarding is unavailable.");
 if(request.headers.has("authorization"))throw new ApiError(401,"Sign in on the website.");
 if(new URL(request.url).searchParams.get("view")==="founder"){
  const f=await founderAccess(request,env);
  if(!f?.memberId)throw new ApiError(403,"Founder access required.");
  return {founder:true,id:f.memberId};
 }
 const m=await getWebsiteMember(request,env);
 if(!m?.id||!(m.status==="active"||payoutRecruiterReady(env)&&m.status==="pending"))throw new ApiError(401,"Sign in on the website.");
 return {founder:false,id:m.id};
}
export async function onRequestGet({request,env}){
 try{const p=await principal(request,env),service=agentBindingService(env);return reply(p.founder?{requests:await service.queue()}:(new URL(request.url).searchParams.get("view")==="banks"?{banks:await service.banks(p.id)}:{request:await service.own(p.id),provisioning:payoutProvisionEnabled(env)}));}catch(e){return failed(e);}
}
export async function onRequestPost({request,env}){
 try{
  const p=await principal(request,env);sameOrigin(request);const d=await bodyJson(request,1200),service=agentBindingService(env);
  if(p.founder&&d.action==="bind")return reply({request:await service.bind(p.id,d)});
  if(p.founder&&d.action==="revoke")return reply(await service.revoke(p.id,d));
  if(!p.founder&&d.action==="resolve")return reply({resolved:await service.resolveAccount(p.id,d)});
  if(!p.founder&&d.action==="provision")return reply({request:await service.provision(p.id,d)});
  if(!p.founder&&d.action==="request")return reply({request:await service.request(p.id,d)});
  if(!p.founder&&d.action==="withdraw")return reply({request:await service.withdraw(p.id)});
  throw new ApiError(400,"Unsupported payout action.");
 }catch(e){return failed(e);}
}
