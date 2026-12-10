import {memberSession} from "../_lib/member.js";
import {bodyJson,ApiError,responseError} from "../_lib/auth.js";
import {seal,unseal,checkEmail,checkPhone} from "../_lib/private.js";
const reply=x=>Response.json(x,{headers:{"cache-control":"no-store"}});
export async function onRequestGet({request,env}){
 try{
  const m=await memberSession(request,env);
  const row=await env.DB.prepare("SELECT email_encrypted,email_iv,phone_encrypted,phone_iv FROM member_private_contacts WHERE member_id=?").bind(m.id).first();
  if(!row)return reply({email:"",phone:""});
  const email=await unseal(env,row.email_encrypted,row.email_iv);
  const phone=row.phone_encrypted?await unseal(env,row.phone_encrypted,row.phone_iv):"";
  return reply({email,phone});
 }catch(e){return responseError(e)}
}
export async function onRequestPost({request,env}){
 try{
  const m=await memberSession(request,env),data=await bodyJson(request);
  const email=checkEmail(data.email),phone=data.phone?checkPhone(data.phone):null;
  const [e,p]=await Promise.all([seal(env,email),phone?seal(env,phone):Promise.resolve(null)]);
  await env.DB.prepare(`INSERT INTO member_private_contacts(member_id,email_encrypted,email_iv,phone_encrypted,phone_iv)
   VALUES (?,?,?,?,?) ON CONFLICT(member_id) DO UPDATE SET
   email_encrypted=excluded.email_encrypted,email_iv=excluded.email_iv,
   phone_encrypted=excluded.phone_encrypted,phone_iv=excluded.phone_iv,updated_at=datetime('now')`)
   .bind(m.id,e.encrypted,e.iv,p?.encrypted||null,p?.iv||null).run();
  return reply({ok:true,message:"Private details saved. These are not shared with other members."});
 }catch(e){return responseError(e)}
}
