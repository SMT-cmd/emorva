import {onboardingAliasPattern,onboardingLinkHeaders,onboardingLinkQuery} from "../../_lib/agent-onboarding-links.js";
import {validAgentOnboardingCode} from "../../_lib/agent-onboarding.js";

// Resolve only eligible verified agents; never expose the referral code on Crown.
export async function onRequestGet({env,params}){
 const alias=typeof params?.alias==="string"?params.alias.toLowerCase():"";
 const fail=(status,message)=>new Response(message,{status,headers:{...onboardingLinkHeaders,"content-type":"text/plain; charset=utf-8"}});
 if(env.WEBSITE_AGENT_WORKSPACE_ENABLED!=="true"||!onboardingAliasPattern.test(alias))return fail(404,"This Crown invitation is not available. Ask your agent for their current link.");
 try{
  const result=await env.DB.prepare(onboardingLinkQuery.byAlias).bind(alias).first();
  if(!validAgentOnboardingCode(result?.referral_code))return fail(404,"This Crown invitation is not available yet. Ask your agent to complete account verification.");
  return new Response(null,{status:302,headers:{...onboardingLinkHeaders,location:"/crown?via="+alias}});
 }catch{return fail(503,"The Crown invitation is temporarily unavailable. Please try again.");}
}
