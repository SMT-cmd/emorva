import {onboardingLinkHeaders,onboardingLinkQuery} from "../_lib/agent-onboarding-links.js";
import {validAgentOnboardingCode} from "../_lib/agent-onboarding.js";

const json=(body,status=200)=>Response.json(body,{status,headers:onboardingLinkHeaders});

export const onRequestPost=async ({request,env})=>{
 if(env.WEBSITE_AGENT_WORKSPACE_ENABLED!=="true")return json({error:"Onboarding link unavailable."},404);
 const {code}=(await request.json().catch(()=>null))||{};
 if(!validAgentOnboardingCode(code))return json({error:"Onboarding link unavailable."},404);
 try{
  // Codes are existing opaque public onboarding tokens, not actor identifiers or contacts.
  const result=await env.DB.prepare(onboardingLinkQuery.byCode).bind(code).first();
  return result?json({alias:result.alias}):json({error:"Onboarding link unavailable."},404);
 }catch{
  return json({error:"Could not load the onboarding link. Try again."},503);
 }
};
