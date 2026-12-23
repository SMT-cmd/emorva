import {createBuildWaveIntroduction} from "../_lib/build-wave-introduction.js";
import {ApiError,bodyJson,responseError} from "../_lib/auth.js";
import {sameOrigin} from "../_lib/telegram-web-session.js";
import {getWebsiteMember} from "../_lib/website-member.js";

const headers={"cache-control":"private, no-store","vary":"Cookie","referrer-policy":"no-referrer"};
export async function onRequestPost({request,env}){
 try{
  if(env.EMORVA_BW_INTRO_CHECKOUT!=="enabled"&&env.EMORVA_BW_INTRO_READS!=="enabled")
   return Response.json({amountMinor:null,state:null,reserved:false},{headers});
  sameOrigin(request);
  const member=await getWebsiteMember(request,env);
  if(!member||member.status!=="active"||member.adult_assurance_status!=="passed"||!member.telegram_user_id)
   throw new ApiError(403,"Sign in to your age-verified Emorva account and link Telegram.");
  const input=await bodyJson(request,800),handler=createBuildWaveIntroduction(env);
  const response=await (input.action==="quote"?handler.quote(member.id,input.id):input.action==="checkout"?handler.checkout(member.id,input):
   input.action==="status"?handler.refresh(member.id,input.id):Promise.reject(new ApiError(400,"Choose a checkout action.")));
  return Response.json(response,{headers});
 }catch(error){
  const r=responseError(error);
  for(const [name,value] of Object.entries(headers))r.headers.set(name,value);
  return r;
 }
}
