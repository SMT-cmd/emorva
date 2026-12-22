import {ApiError,bodyJson,responseError} from "../_lib/auth.js";
import {memberSession,requireAssured} from "../_lib/member.js";
import {requireIntroTelegram} from "../_lib/intro-telegram.js";
import {isStandalone,linkedRequests,requireWebsiteOrigin} from "../_lib/website-connections.js";
import {confirmIntroExchange,introExchangeEnabled,readIntroExchange,validIntroId} from "../_lib/intro-exchange.js";
const headers={"cache-control":"private, no-store","vary":"Cookie, Authorization","referrer-policy":"no-referrer"};
const reply=data=>Response.json(data,{headers});
async function actor(request,env){
 if(!introExchangeEnabled(env))throw new ApiError(404,"Introduction exchange is unavailable.");
 if(isStandalone(request))requireWebsiteOrigin(request);
 const m=await memberSession(request,env);requireAssured(m);
 if(!isStandalone(request)&&!linkedRequests(request,env,m))throw new ApiError(404,"Introduction exchange is unavailable.");
 return m;
}
export async function onRequestGet({request,env}){
 try{
  const m=await actor(request,env),id=new URL(request.url).searchParams.get("id");
  if(!validIntroId(id))throw new ApiError(400,"Choose an introduction.");
  const data=await readIntroExchange(env.DB,id,m.id);
  if(!data)throw new ApiError(404,"Introduction unavailable.");
  return reply(data);
 }catch(error){return responseError(error);}
}
export async function onRequestPost({request,env}){
 try{
  const m=await actor(request,env),{id,confirm}=await bodyJson(request,600);
  if(!validIntroId(id)||confirm!==true)throw new ApiError(400,"Confirm that you want to connect.");
  requireIntroTelegram(env,m);
  return reply(await confirmIntroExchange(env.DB,id,m.id));
 }catch(error){return responseError(error);}
}
