import {memberSession} from "../_lib/member.js";
import {ApiError,responseError} from "../_lib/auth.js";
const reply=x=>Response.json(x,{headers:{"cache-control":"no-store"}});
const allowed=new Map([["image/jpeg","photo"],["image/png","photo"],["image/webp","photo"],["video/mp4","video"],["video/webm","video"]]);
const MAX=15*1024*1024;
export async function onRequestGet({request,env}){
 try{
  const m=await memberSession(request,env);
  const r=await env.DB.prepare("SELECT id,media_type,moderation_status,created_at FROM profile_media WHERE member_id=? ORDER BY created_at DESC LIMIT 20").bind(m.id).all();
  return reply({media:r.results||[]});
 }catch(e){return responseError(e)}
}
export async function onRequestPost({request,env}){
 try{
  const m=await memberSession(request,env);
  if(!env.PROFILE_MEDIA)throw new ApiError(503,"Media storage is not configured.");
  if(!(request.headers.get("content-type")||"").startsWith("multipart/form-data"))throw new ApiError(415,"Upload a photo or video.");
  if(Number(request.headers.get("content-length")||0)>MAX+50000)throw new ApiError(413,"File exceeds the 15 MB limit.");
  const form=await request.formData(),file=form.get("file");
  if(!(file instanceof File)||!allowed.has(file.type)||file.size===0||file.size>MAX)throw new ApiError(400,"Use a JPEG, PNG, WebP, MP4 or WebM file up to 15 MB.");
  const bytes=new Uint8Array(await file.arrayBuffer());
  if(bytes.byteLength!==file.size)throw new ApiError(400,"Invalid file.");
  const isImage=file.type.startsWith("image/");
  const magic=isImage?(file.type==="image/png"&&bytes[0]===137&&bytes[1]===80)||(file.type==="image/jpeg"&&bytes[0]===255&&bytes[1]===216)||(file.type==="image/webp"&&String.fromCharCode(...bytes.slice(8,12))==="WEBP"):(file.type==="video/mp4"&&String.fromCharCode(...bytes.slice(4,8))==="ftyp")||(file.type==="video/webm"&&bytes[0]===26&&bytes[1]===69&&bytes[2]===223&&bytes[3]===163);
  if(!magic)throw new ApiError(400,"The file contents do not match its format.");
  const id=crypto.randomUUID(),key=m.id+"/"+id;
  await env.PROFILE_MEDIA.put(key,bytes,{httpMetadata:{contentType:file.type}});
  try{
   await env.DB.prepare("INSERT INTO profile_media(id,member_id,media_type,audience,moderation_status,storage_key,mime_type,size_bytes) VALUES (?, ?, ?, 'hidden','pending',?,?,?)").bind(id,m.id,allowed.get(file.type),key,file.type,file.size).run();
  }catch(e){await env.PROFILE_MEDIA.delete(key);throw e}
  return reply({ok:true,id,status:"pending",message:"Media received for review. It is not public."});
 }catch(e){return responseError(e)}
}
