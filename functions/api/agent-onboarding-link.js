import {ApiError,boundedBody} from "../_lib/auth.js";
import {onboardingLinkHeaders,onboardingLinkQuery} from "../_lib/agent-onboarding-links.js";
import {validAgentOnboardingCode} from "../_lib/agent-onboarding.js";

const json=(body,status=200)=>Response.json(body,{status,headers:onboardingLinkHeaders});

export const onRequestPost=async ({request,env})=>{
 if(env.WEBSITE_AGENT_WORKSPACE_ENABLED!=="true")return json({error:"Onboarding link unavailable."},404);
 let body;
 try{body=JSON.parse(new TextDecoder().decode(await boundedBody(request,512)));}
 catch(error){return error instanceof ApiError?json({error:error.message},error.status):json({error:"Onboarding link unavailable."},404);}
 const {code}=body||{};
 if(!validAgentOnboardingCode(code))return json({error:"Onboarding link unavailable."},404);
 try{
  // Codes are existing opaque public onboarding tokens, not actor identifiers or contacts.
  const result=await env.DB.prepare(onboardingLinkQuery.byCode).bind(code).first();
  return result?json({alias:result.alias}):json({error:"Onboarding link unavailable."},404);
 }catch{
  return json({error:"Could not load the onboarding link. Try again."},503);
 }
};
