import {memberSession} from "../_lib/member.js";
import {bodyJson,ApiError,responseError} from "../_lib/auth.js";
import {sameOrigin} from "../_lib/telegram-web-session.js";
import {withSigner,publicKey,validEndpoint,sendAlert} from "../_lib/browser-alerts.js";
const reply=data=>Response.json(data,{headers:{"cache-control":"private, no-store","vary":"Cookie"}});
export async function onRequestGet({request,env}){
 try{
  const m=await memberSession(request,env);
  const signer=await withSigner(env);
  if(!signer)return reply({enabled:false});
  return reply({enabled:true,key:publicKey(signer),member:m.id});
 }catch(e){return responseError(e)}
}
export async function onRequestPost({request,env}){
 try{
  sameOrigin(request);
  const {member,action,endpoint}=await bodyJson(request,3000);
  const m=await memberSession(request,env);
  if(m.id!==member)throw new ApiError(409,"Account changed. Refresh this page.");
  if(!validEndpoint(endpoint))throw new ApiError(400,"This push provider is unsupported.");
  if(action==="off"){
   await env.DB.prepare("DELETE FROM browser_alerts WHERE member_id=? AND endpoint=?").bind(m.id,endpoint).run();
   return reply({active:false});
  }
  const signer=await withSigner(env);
  if(!signer||!["active","pending"].includes(m.status))throw new ApiError(403,"Alerts unavailable.");
  if(action==="on"){
   await env.DB.batch([
    env.DB.prepare("INSERT INTO browser_alerts(endpoint,member_id) VALUES (?,?) ON CONFLICT(endpoint) DO UPDATE SET member_id=excluded.member_id,created=unixepoch()").bind(endpoint,m.id),
    env.DB.prepare("DELETE FROM browser_alerts WHERE member_id=? AND endpoint NOT IN (SELECT endpoint FROM browser_alerts WHERE member_id=? ORDER BY created DESC,rowid DESC LIMIT 5)").bind(m.id,m.id)
   ]);
   return reply({active:true});
  }
  if(action==="status")return reply({active:!!await env.DB.prepare("SELECT 1 FROM browser_alerts WHERE member_id=? AND endpoint=?").bind(m.id,endpoint).first()});
  if(action!=="test")throw new ApiError(400,"Unknown action.");
  const test=await env.DB.prepare("UPDATE browser_alerts SET last_test=unixepoch() WHERE member_id=? AND endpoint=? AND last_test<unixepoch()-60 RETURNING member_id").bind(m.id,endpoint).first();
  if(!test)throw new ApiError(429,"Enable alerts or wait a minute before testing again.");
  if(!await sendAlert(signer,m.id,endpoint))throw new ApiError(502,"Couldn’t send the test. Turn alerts off and on again.");
  return reply({active:true});
 }catch(e){return responseError(e)}
}
