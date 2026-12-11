import {canonicalLga,canonicalState} from "../../shared/nigeria-locations.ts";
import {memberSession} from "../_lib/member.js";
import {bodyJson,ApiError,responseError} from "../_lib/auth.js";
const reply=x=>Response.json(x,{headers:{"cache-control":"no-store"}});
const genders=new Set(["male","female","nonbinary","prefer_not_to_say"]);
export async function onRequestGet({request,env}){
 try{
  const m=await memberSession(request,env);
  const row=await env.DB.prepare("SELECT gender,state_region,local_government FROM member_profiles WHERE member_id=?").bind(m.id).first();
  return reply({gender:row?.gender||"",state:row?.state_region||"",lga:row?.local_government||""});
 }catch(e){return responseError(e)}
}
export async function onRequestPost({request,env}){
 try{
  const m=await memberSession(request,env),data=await bodyJson(request);
  const gender=String(data.gender||"");
  const state=typeof data.state==="string"&&data.state.length<=70?canonicalState(data.state):"";
  const suppliedLga=data.lga===undefined?null:typeof data.lga==="string"&&data.lga.length<=60?data.lga.trim():false;
  const lga=suppliedLga?canonicalLga(state,suppliedLga):suppliedLga;
  if(!genders.has(gender)||!state||suppliedLga===false||(suppliedLga&&!lga))throw new ApiError(400,"Choose a valid state and local government area.");
  const row=await env.DB.prepare("SELECT member_id,state_region,local_government FROM member_profiles WHERE member_id=?").bind(m.id).first();
  if(!row)throw new ApiError(409,"Save your basic profile first.");
  await env.DB.prepare("UPDATE member_profiles SET gender=?,state_region=?,local_government=?,updated_at=datetime('now') WHERE member_id=?").bind(gender,state,lga??(canonicalState(row.state_region||"")===state?row.local_government:null),m.id).run();
  return reply({ok:true});
 }catch(e){return responseError(e)}
}
