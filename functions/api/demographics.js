import {memberSession} from "../_lib/member.js";
import {bodyJson,ApiError,responseError} from "../_lib/auth.js";
const reply=x=>Response.json(x,{headers:{"cache-control":"no-store"}});
const genders=new Set(["male","female","nonbinary","prefer_not_to_say"]);
export async function onRequestGet({request,env}){
 try{
  const m=await memberSession(request,env);
  const row=await env.DB.prepare("SELECT gender,state_region FROM member_profiles WHERE member_id=?").bind(m.id).first();
  return reply({gender:row?.gender||"",state:row?.state_region||""});
 }catch(e){return responseError(e)}
}
export async function onRequestPost({request,env}){
 try{
  const m=await memberSession(request,env),data=await bodyJson(request);
  const gender=String(data.gender||""),state=String(data.state||"").trim();
  if(!genders.has(gender)||state.length<2||state.length>70)throw new ApiError(400,"Select a gender and enter a valid state.");
  const row=await env.DB.prepare("SELECT member_id FROM member_profiles WHERE member_id=?").bind(m.id).first();
  if(!row)throw new ApiError(409,"Save your basic profile first.");
  await env.DB.prepare("UPDATE member_profiles SET gender=?,state_region=?,updated_at=datetime('now') WHERE member_id=?").bind(gender,state,m.id).run();
  return reply({ok:true});
 }catch(e){return responseError(e)}
}
