import {namedRecruitmentEnabled} from "./agent-recruitment-links.js";
import {agentReleaseEnv} from "./agent-release-config.js";
import {validPublicAgentSlug} from "../../shared/agent-public-slug.js";
import {ApiError} from "./auth.js";
import {agentSignupProvenanceEnabled} from "./agent-onboarding.js";

export const canonicalReferralOrigin=env=>{
 const configured=env.AGENT_PUBLIC_ORIGIN??"https://emorva.afrinethub.com.ng";
 return /^https:\/\/[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/.test(configured)?configured:null;
};
export const publicAgentPageEnabled=env=>!!env&&agentSignupProvenanceEnabled(env)&&agentReleaseEnv(env,"AGENT_PUBLIC_SLUG_SCHEMA")==="ready"&&agentReleaseEnv(env,"AGENT_PUBLIC_PAGES")==="approved"&&!!canonicalReferralOrigin(env);
export const privateAgentClaimEnabled=publicAgentPageEnabled;
const sql=(db,q,...args)=>db.prepare(q).bind(...args);
const eligible=" FROM website_verified_credit_agents v JOIN members m ON m.id=v.agent_id JOIN agent_onboarding_aliases l ON l.agent_id=v.agent_id WHERE m.status='active'";
export async function publicAgentSlug(env,slug){
 if(!publicAgentPageEnabled(env)||!validPublicAgentSlug(slug))return null;
 return sql(env.DB,"SELECT s.slug FROM agent_public_slugs s JOIN website_verified_credit_agents v ON v.agent_id=s.agent_id JOIN members m ON m.id=v.agent_id JOIN agent_onboarding_aliases l ON l.agent_id=v.agent_id WHERE s.slug=? AND m.status='active'",slug).first();
}
export async function agentSlugStatus(env,id){
 if(!privateAgentClaimEnabled(env))return {state:"disabled"};
 const eligibleAgent=await sql(env.DB,"SELECT v.agent_id"+eligible+" AND v.agent_id=?",id).first();
 if(!eligibleAgent)return {state:"unavailable"};
 const existing=await sql(env.DB,"SELECT slug FROM agent_public_slugs WHERE agent_id=?",id).first();
 return existing?{state:"ready",slug:existing.slug,origin:canonicalReferralOrigin(env)}:{state:"unclaimed",origin:canonicalReferralOrigin(env)};
}
export async function claimAgentSlug(env,id,slug,consent){
 if(!privateAgentClaimEnabled(env))throw new ApiError(404,"Public agent links are unavailable.");
 if(!validPublicAgentSlug(slug)||consent!==true)throw new ApiError(400,"Choose a unique lowercase page name and agree to publish it.");
 const state=await agentSlugStatus(env,id);
 if(state.state==="ready"){
  if(state.slug===slug)return state;
  throw new ApiError(409,"Your existing public link is permanent.");
 }
 if(state.state!=="unclaimed")throw new ApiError(403,"Only an active approved agent may publish a link.");
 const reservation=namedRecruitmentEnabled(env)? " AND NOT EXISTS(SELECT 1 FROM staged_agent_applications p WHERE p.member_id<>?2 AND p.state IN ('pending','approved') AND lower(replace(trim(p.display_name),' ','-'))=?1)" : "";
 await sql(env.DB,"INSERT INTO agent_public_slugs(agent_id,slug,consent_version) SELECT v.agent_id,?1,1"+eligible+" AND v.agent_id=?2"+reservation+" ON CONFLICT DO NOTHING",slug,id).run();
 const current=await agentSlugStatus(env,id);
 if(current.state==="ready"&&current.slug===slug)return current;
 throw new ApiError(409,"This public page name is unavailable. Choose another name.");
}
