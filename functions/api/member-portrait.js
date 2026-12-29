import {memberSession} from "../_lib/member.js";
import {ApiError,bodyJson,responseError} from "../_lib/auth.js";
import {sameOrigin} from "../_lib/telegram-web-session.js";
const reply=value=>Response.json(value,{headers:{"cache-control":"private, no-store","cross-origin-resource-policy":"same-origin"}});
async function handle({env,request}){
 try{
  if(request.method==="POST")sameOrigin(request);
  const m=await memberSession(request,env);
  if(!["active","pending"].includes(m.status))throw new ApiError(403,"Account unavailable.");
  if(request.method==="POST"){
   const b=await bodyJson(request,270000);
   if(b.action==="remove"){
    await env.DB.prepare("UPDATE member_directory_portraits SET jpeg=NULL,consent_ms=NULL WHERE member_id=?").bind(m.id).run();
    return reply({photo:null});
   }
   if(b.action!=="save"||b.consent!==true||typeof b.photo!=="string"||!/^data:image\/jpeg;base64,[a-zA-Z0-9+/]{100,262144}={0,2}$/.test(b.photo))throw new ApiError(400,"Choose a photo and confirm sharing.");
   const bytes=Uint8Array.from(atob(b.photo.slice(23)),c=>c.charCodeAt(0));
   if(bytes.length<128||bytes.length>196608||bytes[0]!==255||bytes[1]!==216||bytes[2]!==255||bytes.at(-2)!==255||bytes.at(-1)!==217)throw new ApiError(400,"Choose a valid photo.");
   const result=await env.DB.prepare(`INSERT INTO member_directory_portraits(member_id,jpeg,consent_ms)
    SELECT m.id,?,? FROM members m JOIN member_profiles p ON p.member_id=m.id WHERE m.id=? AND m.status IN ('active','pending') AND m.adult_assurance_status<>'failed' AND p.age_years BETWEEN 18 AND 99
    ON CONFLICT(member_id) DO UPDATE SET jpeg=excluded.jpeg,consent_ms=excluded.consent_ms`).bind(bytes,Date.now(),m.id).run();
   if(!result.meta.changes)throw new ApiError(403,"Save your adult profile details first.");
   return reply({photo:b.photo});
  }
  const row=await env.DB.prepare("SELECT jpeg FROM member_directory_portraits WHERE member_id=? AND consent_ms IS NOT NULL").bind(m.id).first();
  if(!row?.jpeg)return reply({photo:null});
  const bytes=new Uint8Array(row.jpeg);
  let s="";for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return reply({photo:"data:image/jpeg;base64,"+btoa(s)});
 }catch(error){return responseError(error)}
}
export const onRequestGet=handle;
export const onRequestPost=handle;
