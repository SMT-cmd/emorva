import {ApiError} from "./auth.js";

export const websiteConnectionsTracked=env=>env.WEBSITE_CONNECTIONS_ENABLED==="true";
export const isStandalone=request=>!request.headers.has("authorization");
export const isWebsiteCandidate=(request,env)=>websiteConnectionsTracked(env)&&isStandalone(request);
export const websiteRow=alias=>"(EXISTS (SELECT 1 FROM staged_website_connections w WHERE w.id="+alias+".id))";

// Share nonfinancial request actions for verified, linked Telegram members.
// Checkout, balance, receipt and contact endpoints retain website-only authorization.
export function linkedRequests(request,env,member){
 return !isStandalone(request)&&websiteConnectionsTracked(env)&&env.TELEGRAM_ACCOUNT_LINK_ENABLED==="true"&&env.TELEGRAM_WEB_SIGNIN_ENABLED==="true"&&!!member.telegram_user_id;
}

export function requireWebsiteOrigin(request){
 const origin=request.headers.get("origin"),site=request.headers.get("sec-fetch-site");
 if((origin&&origin!==new URL(request.url).origin)||(site&&site!=="same-origin"&&site!=="none"))
  throw new ApiError(403,"Open the member workspace directly.");
}

export function requireWebsiteConnectionGuards(env){
 if(env.MEMBER_BLOCKING_GUARDS_REQUIRED!=="true")throw new ApiError(503,"Website connections are unavailable.");
}
