import {requireIntroTelegram} from "../_lib/intro-telegram.js";
import {memberSession,requireAssured} from "../_lib/member.js";
import {ApiError,bodyJson,responseError} from "../_lib/auth.js";
import {isStandalone,requireWebsiteOrigin} from "../_lib/website-connections.js";
import {intakeMemberMedia,mediaForConnection,memberMediaEnabled,memberMediaPlayback,mediaWithdrawalEnabled,setMediaGrant,validMediaId,withdrawWebsiteMedia} from "../_lib/member-media.js";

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
  const canWithdraw=mediaWithdrawalEnabled(env)&&isStandalone(request)&&["active","pending"].includes(member.status);
  const fields=canWithdraw?",CASE WHEN storage_key=member_id||'/'||id AND telegram_file_id IS NULL THEN 1 ELSE 0 END AS can_withdraw":"";
  const visible=" AND COALESCE(storage_key,'')<>member_id||'/discover/'||id"+(canWithdraw?" AND withdrawn_at IS NULL":"");
  const {results}=await env.DB.prepare("SELECT id,media_type,moderation_status,created_at"+fields+" FROM profile_media WHERE member_id=?"+visible+" ORDER BY created_at DESC,id LIMIT 20").bind(member.id).all();
  return reply({media:results||[],enabled,canWithdraw,canUpload:enabled&&member.status==="active"&&member.adult_assurance_status==="passed"});
 }catch(error){return responseError(error);}
}

export async function onRequestPost({request,env}){
 try{
  requireWebsiteOrigin(request);
  const member=await memberSession(request,env);
  const type=request.headers.get("content-type")||"";
  const isUpload=type.startsWith("multipart/form-data");
  const data=isUpload?null:await bodyJson(request);
  if(data?.action==="withdraw"){
   if(!mediaWithdrawalEnabled(env)||!isStandalone(request)||!["active","pending"].includes(member.status))throw new ApiError(404,"Media withdrawal is unavailable.");
   if(Object.keys(data).length!==2)throw new ApiError(400,"Choose one media item to withdraw.");
   return reply(await withdrawWebsiteMedia(env,member.id,data.mediaId));
  }
  if(!memberMediaEnabled(env))throw new ApiError(404,"Private media is not available.");
  requireAssured(member);
  if(isUpload){requireIntroTelegram(env,member);return reply(await intakeMemberMedia(request,env,member.id));}
  if(!isStandalone(request))throw new ApiError(404,"Private sharing is available on the Emorva website.");
  return reply(await setMediaGrant(env,member.id,data));
 }catch(error){return responseError(error);}
}
