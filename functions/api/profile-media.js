import {memberSession,requireAssured} from "../_lib/member.js";
import {ApiError,bodyJson,responseError} from "../_lib/auth.js";
import {isStandalone,requireWebsiteOrigin} from "../_lib/website-connections.js";
import {intakeMemberMedia,mediaForConnection,memberMediaEnabled,memberMediaPlayback,setMediaGrant,validMediaId} from "../_lib/member-media.js";

const reply=x=>Response.json(x,{headers:{"cache-control":"private, no-store"}});

export async function onRequestGet({request,env}){
 try{
  requireWebsiteOrigin(request);
  const member=await memberSession(request,env),enabled=memberMediaEnabled(env);
  const query=new URL(request.url).searchParams,connectionId=query.get("connectionId"),play=query.get("play");
  if(connectionId||play){
   if(!enabled||!isStandalone(request))return play?responseError(new ApiError(404,"The media is no longer available.")):reply({available:false});
   requireAssured(member);
   if(!validMediaId(connectionId)||play&&!validMediaId(play))throw new ApiError(400,"Choose a valid connection and media item.");
   return play?await memberMediaPlayback(request,env,member.id,connectionId,play):reply(await mediaForConnection(env,member.id,connectionId));
  }
  const {results}=await env.DB.prepare("SELECT id,media_type,moderation_status,created_at FROM profile_media WHERE member_id=? ORDER BY created_at DESC,id LIMIT 20").bind(member.id).all();
  return reply({media:results||[],enabled,canUpload:enabled&&member.status==="active"&&member.adult_assurance_status==="passed"});
 }catch(error){return responseError(error);}
}

export async function onRequestPost({request,env}){
 try{
  requireWebsiteOrigin(request);
  const member=await memberSession(request,env);
  if(!memberMediaEnabled(env))throw new ApiError(404,"Private media is not available.");
  requireAssured(member);
  const type=request.headers.get("content-type")||"";
  if(type.startsWith("multipart/form-data"))return reply(await intakeMemberMedia(request,env,member.id));
  if(!isStandalone(request))throw new ApiError(404,"Private sharing is available on the Emorva website.");
  return reply(await setMediaGrant(env,member.id,await bodyJson(request)));
 }catch(error){return responseError(error);}
}
