import {validPublicAgentSlug} from "./agent-public-slug.js";
export type OnboardingStatus=({state:"ready";alias:string}|{state:"disabled"|"not-approved"|"verification-required"|"age-review-required"|"unavailable"|"missing-link"|"service-unavailable"})&{recruitmentSlug?:string};
export const officialOrigin="https://emorva.afrinethub.com.ng";
export const validOnboardingAlias=(value:unknown):value is string=>typeof value==="string"&&/^(?:[0-9a-f]{8}|[0-9a-f]{10}|[0-9a-f]{12}|[0-9a-f]{16})$/.test(value);
export function namedCrownReferral(search:string){const v=new URLSearchParams(search).getAll("agentInvite");return v.length===1&&(v[0]==="emorva-network"||validPublicAgentSlug(v[0]))?v[0]:null;}
export function confirmedRecruitmentHref(value:OnboardingStatus|null|undefined){return (value?.recruitmentSlug==="emorva-network"||validPublicAgentSlug(value?.recruitmentSlug))?officialOrigin+"/"+value!.recruitmentSlug:null;}
export function crownReferralAlias(search:string){const values=new URLSearchParams(search).getAll("via");return values.length===1&&validOnboardingAlias(values[0])?values[0]:null;}
export function confirmedOnboardingHref(value:OnboardingStatus|null|undefined){return value?.state==="ready"&&validOnboardingAlias(value.alias)?officialOrigin+"/a/"+value.alias:null;}
export function confirmedCrownOnboardingHref(value:OnboardingStatus|null|undefined){const href=confirmedOnboardingHref(value);return href?href+"/crown":null;}
export function onboardingMessage(value:OnboardingStatus|null|undefined){
 switch(value?.state){
  case "age-review-required":return {title:"Review your age check",detail:"Your agent application is still approved. A previous personal age check was not confirmed, so invitation links are currently unavailable. Retry the check when ready or contact Emorva Support; you can still edit your private profile."};
 case "verification-required":return {title:"Application approved. Invitation links unavailable",detail:"Your agent application is approved, but invitation links could not be confirmed. Contact support to check your account. Personal matchmaking verification is separate."};
  case "disabled":return {title:"Agent onboarding is unavailable",detail:"The agent workspace is currently switched off. Existing account and credit records have not changed."};
  case "not-approved":return {title:"Agent application not approved",detail:"Agent invitation links are available once your application is approved and account eligibility is confirmed."};
  case "missing-link":return {title:"Member link not prepared",detail:"This agent is eligible. Prepare the existing account’s short link without allocating credits or changing permissions."};
  case "unavailable":return {title:"Agent account unavailable",detail:"The application is approved, but the account is not currently eligible to invite members. Check its account status."};
  default:return {title:"Member link could not be confirmed",detail:"Refresh the account status before sharing a link. No link has been generated or replaced."};
 }
}
