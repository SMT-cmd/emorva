import {requireIntroTelegram} from "../_lib/intro-telegram.js";
import {requireAssured} from "../_lib/member.js";
import {ApiError,responseError} from "../_lib/auth.js";
import {isStandalone,requireWebsiteOrigin} from "../_lib/website-connections.js";
import {discoveryPhotoEnabled,ownDiscoveryPhoto,readDiscoveryPhoto,uploadDiscoveryPhoto,withdrawDiscoveryPhoto} from "../_lib/discovery-photo.js";

import {sameOrigin} from "../_lib/telegram-web-session.js";
import {getWebsiteMember} from "../_lib/website-member.js";
async function websiteMember(request,env){
 const member=await getWebsiteMember(request,env);
 if(!member)throw new ApiError(401,"Sign in to the Emorva website.");
 return member;
}
const json=value=>Response.json(value,{headers:{"cache-control":"private, no-store"}});
function guard(request){
 requireWebsiteOrigin(request);
 if(!isStandalone(request))throw new ApiError(404,"Discover photos are available on the Emorva website.");
}
export async function onRequestGet({request,env}){
 try{
  guard(request);
  const q=new URL(request.url).searchParams,haveQuery=q.has("receipt")||q.has("member")||q.has("photo");
  if(!discoveryPhotoEnabled(env)){
   if(haveQuery)throw new ApiError(404,"The Discover photo is not available.");
   return json({enabled:false});
  }
  const member=await websiteMember(request,env);requireAssured(member);
  return haveQuery?await readDiscoveryPhoto(env,member.id,{receiptId:q.get("receipt"),memberId:q.get("member"),id:q.get("photo")}):
   json({enabled:true,...await ownDiscoveryPhoto(env,member.id)});
 }catch(error){return responseError(error);}
}
export async function onRequestPost({request,env}){
 try{
  guard(request);sameOrigin(request);
  if(!discoveryPhotoEnabled(env))throw new ApiError(404,"Discover photos are unavailable.");
  const member=await websiteMember(request,env);requireAssured(member);
  requireIntroTelegram(env,member);
  return json(await uploadDiscoveryPhoto(request,env,member.id));
 }catch(error){return responseError(error);}
}
export async function onRequestDelete({request,env}){
 try{
  guard(request);sameOrigin(request);
  if(env.DISCOVERY_PHOTO_ENABLED!=="true")throw new ApiError(404,"Discover photos are unavailable.");
  const member=await websiteMember(request,env);
  return json(await withdrawDiscoveryPhoto(env,member.id));
 }catch(error){return responseError(error);}
}
