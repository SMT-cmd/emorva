import {ApiError,authenticate,responseError} from "./auth.js";
import {requireOperator,operationsEnabled} from "./operations-access.js";
import {telegramMember} from "./telegram-web-session.js";
import {getWebsiteMember} from "./website-member.js";

import {supportTopics} from "../../shared/support-outcomes.ts";

export const supportKinds=new Set(Object.keys(supportTopics));
const headers={"cache-control":"private, no-store","vary":"Cookie, Authorization","cross-origin-resource-policy":"same-origin","referrer-policy":"no-referrer"};
export const reply=body=>Response.json(body,{headers});
export function failure(error){
 const res=responseError(error);
 for(const [name,value] of Object.entries(headers))res.headers.set(name,value);
 return res;
}
export function enabled(env){return env.MEMBER_SUPPORT_ENABLED==="true"&&operationsEnabled(env);}
export async function supportSchemaReady(env){
 return !!await env.DB.prepare("SELECT 1 FROM pragma_table_info('member_support_requests') WHERE name='outcome'").bind().first();
}
export function guard(request,env){
 if(!enabled(env))throw new ApiError(404,"Support requests are unavailable.");
 const site=request.headers.get("sec-fetch-site");
 if(site&&site!=="same-origin"&&site!=="none")throw new ApiError(403,"Open Emorva directly.");
}
export async function member(request,env){
 guard(request,env);
 const account=request.headers.has("authorization")
  ?await telegramMember(env,(await authenticate(request,env)).telegramId)
  :await getWebsiteMember(request,env);
 if(!account||!["pending","active"].includes(account.status))throw new ApiError(401,"Sign in to Emorva.");
 return account.id;
}
export async function reviewer(request,env){
 guard(request,env);
 return (await requireOperator(request,env,"trust_safety")).memberId;
}
export const activeMember="EXISTS(SELECT 1 FROM members WHERE id=? AND status IN ('pending','active'))";
export const otherReviewer="EXISTS(SELECT 1 FROM staged_operations_roles o JOIN members m ON m.id=o.member_id WHERE o.member_id<>? AND o.role='trust_safety' AND o.revoked_at IS NULL AND m.status='active')";
export const authorizedReviewer="EXISTS(SELECT 1 FROM staged_operations_roles o JOIN members m ON m.id=o.member_id WHERE o.member_id=? AND o.role='trust_safety' AND o.revoked_at IS NULL AND m.status='active')";
