import {interactionOpenSql,memberBlockingGuardEnabled,unblockedPairSql} from "../_lib/member-blocking.js";
import {memberSession,requireAssured} from "../_lib/member.js";
import {bodyJson,ApiError,responseError} from "../_lib/auth.js";
import {unseal,seal} from "../_lib/private.js";
const reply=x=>Response.json(x,{headers:{"cache-control":"no-store"}});
export async function onRequestPost({request,env}){
 try{
  const m=await memberSession(request,env);requireAssured(m);
  const data=await bodyJson(request),id=String(data.introductionId||""),approve=data.approve===true;
  if(!/^[a-f0-9-]{36}$/.test(id)||typeof data.approve!=="boolean")throw new ApiError(400,"Choose whether to authorize phone sharing.");
  const blocking=memberBlockingGuardEnabled(env);
  const gate=interactionOpenSql(blocking,"i.id")+" AND "+unblockedPairSql(blocking,"i.requester_id","i.recipient_id");
  const participant="i.id=? AND (i.requester_id=? OR i.recipient_id=?) AND "+gate;
  const ready="i.state IN ('pending_payment','recipient_accepted','both_accepted')";
  const intro=await env.DB.prepare("SELECT id,state,requester_id,recipient_id FROM introduction_requests i WHERE "+participant).bind(id,m.id,m.id).first();
  if(!intro)throw new ApiError(404,"Introduction not found.");
  if(!["pending_payment","recipient_accepted","both_accepted"].includes(intro.state))throw new ApiError(409,"Introduction is not awaiting settlement.");
  if(!approve){
   await env.DB.prepare("UPDATE introduction_contact_consents SET withdrawn_at=datetime('now') WHERE introduction_id=? AND member_id=? AND EXISTS (SELECT 1 FROM introduction_requests i WHERE "+participant+" AND "+ready+")").bind(id,m.id,id,m.id,m.id).run();
   return reply({ok:true,approved:false});
  }
  const contact=await env.DB.prepare("SELECT phone_encrypted,phone_iv FROM member_private_contacts WHERE member_id=?").bind(m.id).first();
  if(!contact?.phone_encrypted)throw new ApiError(400,"Add a phone number in Private Details first.");
  const phone=await unseal(env,contact.phone_encrypted,contact.phone_iv),sealed=await seal(env,phone);
  const result=await env.DB.prepare(`INSERT INTO introduction_contact_consents(introduction_id,member_id,channel,encrypted_value,encrypted_iv,approved_at,withdrawn_at)
   SELECT ?,?,'phone',?,?,datetime('now'),NULL FROM introduction_requests i
   WHERE ${participant} AND ${ready} ON CONFLICT(introduction_id,member_id) DO UPDATE SET
   encrypted_value=excluded.encrypted_value,encrypted_iv=excluded.encrypted_iv,
   approved_at=datetime('now'),withdrawn_at=NULL`).bind(id,m.id,sealed.encrypted,sealed.iv,id,m.id,m.id).run();
  if(result.meta?.changes!==1)throw new ApiError(404,"Introduction not found.");
  return reply({ok:true,approved:true,contactsShared:false,message:"Consent recorded. No phone numbers are shared until the payment and bilateral consent checks are implemented."});
 }catch(e){return responseError(e)}
}
