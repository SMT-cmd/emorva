import {bodyJson,responseError} from "../_lib/auth.js";
import {decideMedia,mediaReviewQueue,privateReviewPlayback,requireMediaReviewer} from "../_lib/media-moderation.js";
import {sameOrigin} from "../_lib/telegram-web-session.js";

const reply=x=>Response.json(x,{headers:{"cache-control":"private, no-store, max-age=0","cross-origin-resource-policy":"same-origin","referrer-policy":"no-referrer"}});
export async function onRequestGet({request,env}){
 try{
  const reviewer=await requireMediaReviewer(request,env);
  const q=new URL(request.url).searchParams;
  if(q.has("preview"))return await privateReviewPlayback(request,env,reviewer,q.get("preview"));
  return reply(await mediaReviewQueue(env,reviewer,q.get("after")));
 }catch(e){return responseError(e);}
}
export async function onRequestPost({request,env}){
 try{
  const reviewer=await requireMediaReviewer(request,env);
  sameOrigin(request);
  return reply(await decideMedia(env,reviewer,await bodyJson(request,1000)));
 }catch(e){return responseError(e);}
}
