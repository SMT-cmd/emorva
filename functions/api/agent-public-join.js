import {validPublicAgentSlug} from "../../shared/agent-public-slug.js";
import {ApiError} from "../_lib/auth.js";
import {bodyJson,responseError} from "../_lib/auth.js";
import {sameOrigin} from "../_lib/telegram-web-session.js";
import {getWebsiteMember} from "../_lib/website-member.js";
import {publicAgentSlug} from "../_lib/agent-public-pages.js";

const headers={"cache-control":"private, no-store","vary":"Cookie","referrer-policy":"no-referrer"};
const reply=value=>Response.json(value,{headers});
function failure(error){const r=responseError(error);for(const [k,v] of Object.entries(headers))r.headers.set(k,v);return r}
async function principal(request,env){
 const member=await getWebsiteMember(request,env);
 if(!member||!["active","pending"].includes(member.status))throw new ApiError(401,"Sign in first.");
 return member.id;
}
async function status(env,id,slug){
 if(!validPublicAgentSlug(slug)||!await publicAgentSlug(env,slug))return {state:"unavailable"};
 const current=await env.DB.prepare("SELECT l.agent_id,s.slug FROM referral_credit_members l LEFT JOIN agent_public_slugs s ON s.agent_id=l.agent_id WHERE l.member_id=?").bind(id).first();
 if(current)return {state:current.slug===slug?"linked":"already-assigned"};
 const self=await env.DB.prepare("SELECT 1 AS yes FROM agent_public_slugs WHERE agent_id=? AND slug=?").bind(id,slug).first();
 return {state:self?"unavailable":"unassigned"};
}
export async function onRequestGet({request,env}){
 try{return reply(await status(env,await principal(request,env),new URL(request.url).searchParams.get("slug")))}catch(e){return failure(e)}
}
export async function onRequestPost({request,env}){
 try{
  sameOrigin(request);
  const id=await principal(request,env),body=await bodyJson(request,500),slug=body.slug;
  if(body.consent!==true||!validPublicAgentSlug(slug))throw new ApiError(400,"Agree to the agent assignment first.");
  const before=await status(env,id,slug);
  if(before.state==="linked")return reply(before);
  if(before.state!=="unassigned")throw new ApiError(409,"Your account already has an agent, or the invitation is unavailable.");
  await env.DB.prepare(`INSERT INTO referral_credit_members(member_id,agent_id)
  SELECT m.id,v.agent_id FROM members m CROSS JOIN website_verified_credit_agents v
  JOIN agent_public_slugs s ON s.agent_id=v.agent_id JOIN members agent ON agent.id=v.agent_id
  JOIN agent_onboarding_aliases l ON l.agent_id=v.agent_id
  WHERE m.id=? AND m.status IN ('active','pending') AND s.slug=? AND agent.status='active' AND m.id<>v.agent_id
  ON CONFLICT(member_id) DO NOTHING`).bind(id,slug).run();
  const after=await status(env,id,slug);
  if(after.state!=="linked")throw new ApiError(409,"Your account already has an agent, or the invitation is unavailable.");
  return reply(after);
 }catch(e){return failure(e)}
}
