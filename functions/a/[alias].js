import {onboardingAliasPattern,onboardingLinkHeaders,onboardingLinkQuery} from "../_lib/agent-onboarding-links.js";
import {validAgentOnboardingCode} from "../_lib/agent-onboarding.js";

const unavailable=(status,message)=>new Response(message,{
 status,headers:{...onboardingLinkHeaders,"content-type":"text/plain; charset=utf-8"}
});

export const onRequestGet=async ({env,params})=>{
 const alias=typeof params?.alias==="string"?params.alias.toLowerCase():"";
 if(env.WEBSITE_AGENT_WORKSPACE_ENABLED!=="true"||!onboardingAliasPattern.test(alias)){
  return unavailable(404,"This Emorva onboarding link is not available. Ask your agent for their current link.");
 }
 try{
  const result=await env.DB.prepare(onboardingLinkQuery.byAlias).bind(alias).first();
  if(!validAgentOnboardingCode(result?.referral_code)){
   return unavailable(404,"This Emorva onboarding link is not available. Ask your agent for their current link.");
  }
  return new Response(null,{
   status:302,headers:{...onboardingLinkHeaders,location:"/sign-in/email?join="+encodeURIComponent(result.referral_code)}
  });
 }catch{
  return unavailable(503,"Emorva onboarding is temporarily unavailable. Please try this link again shortly.");
 }
};
