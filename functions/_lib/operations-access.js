import {ApiError} from "./auth.js";
import {emailMember} from "./email-signin.js";
import {getWebMember} from "./telegram-web-session.js";
export const ROLES=new Set(["trust_safety","finance"]);
export function operationsEnabled(env){return env.OPERATIONS_ROLES_ENABLED==="true"&&!!env.DB;}
export async function operationsMember(request,env){
 if(!operationsEnabled(env))throw new ApiError(404,"Staff operations are not available.");
 // Staff must use a signed website session. Never accept role claims, Telegram init
 // data, or a bearer header supplied by the client.
 if(request.headers.has("authorization"))throw new ApiError(401,"Sign in to the website.");
 const member=await getWebMember(request,env)||await emailMember(request,env);
 if(!member)throw new ApiError(401,"Sign in to the website.");
 return member;
}
export async function operatorRoles(request,env){
 const member=await operationsMember(request,env);
 if(member.status!=="active")return {memberId:member.id,roles:[],eligible:false};
 const roles=(await env.DB.prepare("SELECT role FROM staged_operations_roles WHERE member_id=? AND revoked_at IS NULL ORDER BY role").bind(member.id).all()).results||[];
 return {memberId:member.id,roles:roles.map(v=>v.role).filter(role=>ROLES.has(role)),eligible:true};
}
export async function requireOperator(request,env,role){
 if(!ROLES.has(role))throw new ApiError(403,"You do not have access to this workspace.");
 const operator=await operatorRoles(request,env);
 if(!operator.roles.includes(role))throw new ApiError(403,"You do not have access to this workspace.");
 return {memberId:operator.memberId};
}
