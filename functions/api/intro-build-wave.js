import {createPaystackIntroduction,directIntroInstalled} from "../_lib/paystack-introduction.js";
import {createBuildWaveIntroduction} from "../_lib/build-wave-introduction.js";
import {ApiError,bodyJson,responseError} from "../_lib/auth.js";
import {sameOrigin} from "../_lib/telegram-web-session.js";
import {getWebsiteMember} from "../_lib/website-member.js";

const headers={"cache-control":"private, no-store","vary":"Cookie","referrer-policy":"no-referrer"};
export async function onRequestPost({request,env}){
 try{
  if(env.EMORVA_DIRECT_CONNECTIONS_ENABLED!=="true"&&!directIntroInstalled(env)&&env.EMORVA_BW_INTRO_CHECKOUT!=="enabled"&&env.EMORVA_BW_INTRO_READS!=="enabled")
   return Response.json({amountMinor:null,state:null,reserved:false},{headers});
  sameOrigin(request);
  const member=await getWebsiteMember(request,env);
  if(!member||member.status!=="active"||member.adult_assurance_status!=="passed"||!member.telegram_user_id)
   throw new ApiError(403,"Sign in to your age-verified Emorva account and link Telegram.");
  const input=await bodyJson(request,800);
  const direct=createPaystackIntroduction(env),directMode=env.EMORVA_DIRECT_CONNECTIONS_ENABLED==="true";
  // Preserve existing Build Wave reconciliation, never initialize new Build Wave
  // orders during direct mode. The database also excludes parallel reservations.
  const old=directIntroInstalled(env)&&typeof input.id==="string"&&await env.DB.prepare("SELECT 1 FROM staged_intro_build_wave_orders WHERE connection_id=? AND payer_id=?").bind(input.id,member.id).first();
  if(old&&input.action==="checkout"&&directMode)throw new ApiError(409,"Check the existing payment before starting another.");
  const handler=await direct.has(member.id,input.id)||directMode&&!old?direct:createBuildWaveIntroduction(env);
  const response=await (input.action==="quote"?handler.quote(member.id,input.id):input.action==="checkout"?handler.checkout(member.id,input):
   input.action==="status"?handler.refresh(member.id,input.id):Promise.reject(new ApiError(400,"Choose a checkout action.")));
  return Response.json(old&&directMode&&input.action==="quote"?{...response,amountMinor:null}:response,{headers});
 }catch(error){
  const r=responseError(error);
  for(const [name,value] of Object.entries(headers))r.headers.set(name,value);
  return r;
 }
}
