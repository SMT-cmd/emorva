import {recordHistoricalGuideStop} from "../_lib/telegram-historical-guide-invite.js";
import {ApiError,bodyJson,responseError} from "../_lib/auth.js";
import {memberSession} from "../_lib/member.js";
import {sameOrigin} from "../_lib/telegram-web-session.js";
const reply=x=>Response.json(x,{headers:{"cache-control":"private, no-store","vary":"Cookie"}});
function enabled(env){
 if(env.TELEGRAM_MEMBER_NOTIFICATIONS_ENABLED!=="true")throw new ApiError(404,"Notifications are not open.");
}
export async function onRequestGet({request,env}){
 try{
  enabled(env);
  const member=await memberSession(request,env);
  const preference=await env.DB.prepare("SELECT 1 FROM staged_website_notification_optins WHERE member_id=?").bind(member.id).first();
  return reply({enabled:true,linked:!!member.telegram_user_id,optedIn:!!preference});
 }catch(e){return responseError(e);}
}
export async function onRequestPost({request,env}){
 try{
  enabled(env);sameOrigin(request);
  const {optedIn}=await bodyJson(request,500);
  if(typeof optedIn!=="boolean")throw new ApiError(400,"Choose whether to receive Telegram updates.");
  const member=await memberSession(request,env);
  if(optedIn){
   if(!member.telegram_user_id||member.status!=="active"||member.adult_assurance_status!=="passed")throw new ApiError(403,"Link Telegram and verify your age before enabling updates.");
   await env.DB.prepare("INSERT OR IGNORE INTO staged_website_notification_optins(member_id) VALUES(?)").bind(member.id).run();
  }else{
   if(member.telegram_user_id)await recordHistoricalGuideStop(env,String(member.telegram_user_id));
   await env.DB.batch([
    env.DB.prepare("DELETE FROM staged_website_notification_optins WHERE member_id=?").bind(member.id),
    env.DB.prepare("DELETE FROM staged_website_outbox WHERE member_id=?").bind(member.id)
   ]);
  }
  return reply({enabled:true,linked:!!member.telegram_user_id,optedIn});
 }catch(e){return responseError(e);}
}
