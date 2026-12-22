import {introExchangeEnabled,markedIntro} from "../_lib/intro-exchange.js";
import {interactionOpenSql,memberBlockingGuardEnabled,unblockedPairSql} from "../_lib/member-blocking.js";
import {memberSession,requireAssured} from "../_lib/member.js";
import {bodyJson,ApiError,responseError} from "../_lib/auth.js";
import {unseal} from "../_lib/private.js";
import {isStandalone,requireWebsiteConnectionGuards,requireWebsiteOrigin,websiteConnectionsTracked,websiteRow} from "../_lib/website-connections.js";

const reply=x=>Response.json(x,{headers:{"cache-control":"private, no-store","referrer-policy":"no-referrer","cross-origin-resource-policy":"same-origin"}});
const idOk=id=>typeof id==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id);
const adult=column=>"EXISTS (SELECT 1 FROM members m WHERE m.id="+column+" AND m.status='active' AND m.adult_assurance_status='passed')";
const currentPair="i.requester_approved_at IS NOT NULL AND i.recipient_approved_at IS NOT NULL AND julianday(i.expires_at)>julianday('now') AND "+adult("i.requester_id")+" AND "+adult("i.recipient_id");
const phoneCurrent=(permission,details)=>details+".member_id="+permission+".member_id AND "+details+".phone_encrypted="+permission+".encrypted_value AND "+details+".phone_iv="+permission+".encrypted_iv";
const unreversed="NOT EXISTS (SELECT 1 FROM staged_web_connection_spends s JOIN staged_web_credit_reversals r ON r.spend_id=s.id WHERE s.connection_id=i.id)";
const gate=env=>{
 const blocking=memberBlockingGuardEnabled(env);
 return "i.id=? AND (i.requester_id=? OR i.recipient_id=?) AND "+interactionOpenSql(blocking,"i.id")+" AND "+unblockedPairSql(blocking,"i.requester_id","i.recipient_id")+(introExchangeEnabled(env)?" AND NOT "+markedIntro("i"):"");
};
function releaseEnabled(env){
 return env.WEBSITE_CONTACT_RELEASE_ENABLED==="true"&&websiteConnectionsTracked(env)&&env.MEMBER_BLOCKING_GUARDS_REQUIRED==="true";
}
function readyForConsent(website){
 return currentPair+" AND "+(website?"i.state IN ('pending_payment','completed') AND "+unreversed:"i.state IN ('pending_payment','recipient_accepted','both_accepted')");
}

export async function onRequestGet({request,env}){
 try{
  requireWebsiteOrigin(request);
  if(!isStandalone(request)||!releaseEnabled(env))return reply({available:false});
  const member=await memberSession(request,env);
  requireAssured(member);
  const id=new URL(request.url).searchParams.get("introductionId");
  if(!idOk(id))throw new ApiError(400,"Choose a valid introduction.");
  const row=await env.DB.prepare("SELECT i.state,EXISTS(SELECT 1 FROM introduction_contact_consents mine JOIN member_private_contacts d ON "+phoneCurrent("mine","d")+" WHERE mine.introduction_id=i.id AND mine.member_id=? AND mine.withdrawn_at IS NULL) approved FROM introduction_requests i WHERE "+gate(env)+" AND "+websiteRow("i")+" AND "+readyForConsent(true)).bind(member.id,id,member.id,member.id).first();
  if(!row)return reply({available:false});
  const approved=row.approved===1;
  if(!approved||row.state!=="completed")return reply({available:true,approved,contact:null});
  const readPeer=()=>env.DB.prepare("SELECT theirs.encrypted_value,theirs.encrypted_iv FROM introduction_requests i"+
   " JOIN introduction_contact_consents mine ON mine.introduction_id=i.id AND mine.member_id=? AND mine.withdrawn_at IS NULL"+
   " JOIN introduction_contact_consents theirs ON theirs.introduction_id=i.id AND theirs.member_id=CASE WHEN i.requester_id=mine.member_id THEN i.recipient_id ELSE i.requester_id END AND theirs.withdrawn_at IS NULL"+
   " JOIN member_private_contacts my_phone ON "+phoneCurrent("mine","my_phone")+
   " JOIN member_private_contacts their_phone ON "+phoneCurrent("theirs","their_phone")+
   " WHERE "+gate(env)+" AND "+websiteRow("i")+" AND "+readyForConsent(true)+
   " AND i.state='completed' AND EXISTS (SELECT 1 FROM staged_web_connection_spends s WHERE s.connection_id=i.id AND s.payer_id=i.requester_id)")
   .bind(member.id,id,member.id,member.id).first();
  const peer=await readPeer();
  if(!peer)return reply({available:true,approved,contact:null});
  const contact=await unseal(env,peer.encrypted_value,peer.encrypted_iv);
  const fresh=await readPeer();
  return reply({available:true,approved,contact:fresh?.encrypted_value===peer.encrypted_value&&fresh.encrypted_iv===peer.encrypted_iv?contact:null});
 }catch(error){return responseError(error);}
}

export async function onRequestPost({request,env}){
 try{
  requireWebsiteOrigin(request);
  const m=await memberSession(request,env);
  requireAssured(m);
  const {introductionId:id,approve}=await bodyJson(request);
  if(!idOk(id)||typeof approve!=="boolean")throw new ApiError(400,"Choose whether to authorize phone sharing.");
  const participant=gate(env),tracked=websiteConnectionsTracked(env);
  if(tracked)requireWebsiteConnectionGuards(env);
  const staged=tracked?websiteRow("i"):"0";
  const intro=await env.DB.prepare("SELECT i.id,"+staged+" AS website FROM introduction_requests i WHERE "+participant).bind(id,m.id,m.id).first();
  if(!intro||intro.website===1&&!isStandalone(request))throw new ApiError(404,"Introduction not found.");
  if(!approve){
   await env.DB.prepare("UPDATE introduction_contact_consents SET withdrawn_at=datetime('now') WHERE introduction_id=? AND member_id=? AND withdrawn_at IS NULL").bind(id,m.id).run();
   return reply({ok:true,approved:false,contactsShared:false});
  }
  const website=intro.website===1;
  if(website&&!releaseEnabled(env))throw new ApiError(404,"Contact sharing is unavailable.");
  const ready=readyForConsent(website);
  const active=await env.DB.prepare("SELECT i.id FROM introduction_requests i WHERE "+participant+" AND "+ready).bind(id,m.id,m.id).first();
  if(!active)throw new ApiError(409,"This request cannot accept contact permission.");
  const contact=await env.DB.prepare("SELECT phone_encrypted,phone_iv FROM member_private_contacts WHERE member_id=?").bind(m.id).first();
  if(!contact?.phone_encrypted)throw new ApiError(400,"Add a phone number in Private Details first.");
  // Save permission for the exact currently stored phone. Replacing or clearing it makes previous permission unusable.
  const result=await env.DB.prepare("INSERT INTO introduction_contact_consents(introduction_id,member_id,channel,encrypted_value,encrypted_iv,approved_at,withdrawn_at)"+
   " SELECT ?,?,'phone',?,?,datetime('now'),NULL FROM introduction_requests i WHERE "+participant+" AND "+ready+
   " AND EXISTS (SELECT 1 FROM member_private_contacts WHERE member_id=? AND phone_encrypted=? AND phone_iv=?)"+
   " ON CONFLICT(introduction_id,member_id) DO UPDATE SET encrypted_value=excluded.encrypted_value,encrypted_iv=excluded.encrypted_iv,approved_at=datetime('now'),withdrawn_at=NULL")
   .bind(id,m.id,contact.phone_encrypted,contact.phone_iv,id,m.id,m.id,m.id,contact.phone_encrypted,contact.phone_iv).run();
  if(result.meta?.changes!==1)throw new ApiError(404,"Introduction not found.");
  return reply({ok:true,approved:true,contactsShared:false,message:"Phone-sharing permission saved."});
 }catch(error){return responseError(error);}
}
