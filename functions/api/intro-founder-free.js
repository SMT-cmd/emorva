import {ApiError,bodyJson,responseError} from "../_lib/auth.js";
import {completeDirectFounderConnection,directConnectionsEnabled} from "../_lib/founder-direct-connections.js";
import {getWebsiteMember} from "../_lib/website-member.js";
import {sameOrigin} from "../_lib/telegram-web-session.js";
import {requireAssured} from "../_lib/member.js";
import {requireIntroTelegram} from "../_lib/intro-telegram.js";
const headers={"cache-control":"private, no-store","vary":"Cookie","referrer-policy":"no-referrer"};
export async function onRequestPost({request,env}){
 try{
  if(!directConnectionsEnabled(env))throw new ApiError(404,"Complimentary connection is unavailable.");
  sameOrigin(request);
  const member=await getWebsiteMember(request,env);
  if(!member)throw new ApiError(401,"Sign in on the standalone website.");
  requireAssured(member);requireIntroTelegram(env,member);
  const data=await bodyJson(request,600);
  if(data.confirmed!==true)throw new ApiError(400,"Confirm the complimentary connection.");
  return Response.json(await completeDirectFounderConnection(env,member.id,data.id),{headers});
 }catch(error){
  const response=responseError(error);
  for(const [name,value] of Object.entries(headers))response.headers.set(name,value);
  return response;
 }
}
