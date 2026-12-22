import {memberSession,requireAssured} from "../_lib/member.js";
import {bodyJson,ApiError,responseError} from "../_lib/auth.js";
import {requireIntroTelegram} from "../_lib/intro-telegram.js";
import {getIntent} from "../_lib/catalog.js";
const reply=x=>Response.json(x,{headers:{"cache-control":"no-store"}});
export async function onRequestGet({request,env}){
 try{
  const m=await memberSession(request,env);
  const r=await env.DB.prepare("SELECT id,intent_id,started_at,expires_at,state FROM availability_sessions WHERE member_id=? ORDER BY started_at DESC LIMIT 40").bind(m.id).all();
  return reply({sessions:r.results||[],pricingEnabled:false});
 }catch(e){return responseError(e)}
}
export async function onRequestPost({request,env}){
 try{
  const m=await memberSession(request,env);requireAssured(m);requireIntroTelegram(env,m);
  const data=await bodyJson(request),intent=String(data.intent||"");
  if(!getIntent(intent))throw new ApiError(400,"Choose a valid availability category.");
  const allowed=await env.DB.prepare("SELECT p.visibility,p.permits_invites FROM member_profiles p JOIN member_intents i ON i.member_id=p.member_id AND i.intent_id=? AND i.enabled=1 WHERE p.member_id=?").bind(intent,m.id).first();
  if(!allowed||allowed.visibility!=="discovery"||allowed.permits_invites!==1)throw new ApiError(403,"Publish your profile and enable this category before becoming available.");
  const now=new Date(),expires=new Date(now.getTime()+24*3600*1000).toISOString();
  const old=await env.DB.prepare("SELECT id FROM availability_sessions WHERE member_id=? AND intent_id=? AND state='reserved' AND expires_at>?").bind(m.id,intent,now.toISOString()).first();
  if(old)return reply({ok:true,id:old.id,alreadyActive:true});
  const id=crypto.randomUUID();
  await env.DB.batch([
   env.DB.prepare("UPDATE availability_sessions SET state='expired',settled_at=datetime('now') WHERE member_id=? AND intent_id=? AND state='reserved' AND expires_at<=?").bind(m.id,intent,now.toISOString()),
   env.DB.prepare("INSERT OR IGNORE INTO availability_sessions(id,member_id,intent_id,started_at,expires_at,state,reserve_credits) VALUES (?,?,?,?,?,'reserved',0)").bind(id,m.id,intent,now.toISOString(),expires)
  ]);
  const active=await env.DB.prepare("SELECT id,expires_at FROM availability_sessions WHERE member_id=? AND intent_id=? AND state='reserved' ORDER BY started_at DESC LIMIT 1").bind(m.id,intent).first();
  if(!active)throw new ApiError(503,"Availability could not be activated.");
  return reply({ok:true,id:active.id,expiresAt:active.expires_at,pricingEnabled:false});
 }catch(e){return responseError(e)}
}
export async function onRequestDelete({request,env}){
 try{
  const m=await memberSession(request,env);const data=await bodyJson(request);
  const id=String(data.id||"");
  if(!/^[0-9a-f-]{36}$/.test(id))throw new ApiError(400,"Invalid availability session.");
  const r=await env.DB.prepare("UPDATE availability_sessions SET state='cancelled',settled_at=datetime('now') WHERE id=? AND member_id=? AND state='reserved'").bind(id,m.id).run();
  return reply({ok:true,changed:Number(r.meta?.changes||0)});
 }catch(e){return responseError(e)}
}
