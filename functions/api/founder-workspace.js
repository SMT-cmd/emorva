import {ApiError,bodyJson,responseError} from "../_lib/auth.js";
import {getTelegramFounder} from "../_lib/telegram-web-session.js";
import {getFounder} from "../_lib/founder-signin.js";
import {agentWorkspaceSql,makeAgentReferral} from "../_lib/agent-workspace.js";
const reply=data=>Response.json(data,{headers:{"cache-control":"no-store"}});
const idOk=x=>typeof x==="string"&&/^[A-Za-z0-9_:-]{1,120}$/.test(x);
async function owner(request,env){
 if(request.headers.has("authorization"))throw new ApiError(401,"Sign in as the founder.");
 const f=env.FOUNDER_TELEGRAM_SIGNIN_ENABLED==="true"?await getTelegramFounder(request,env):await getFounder(request,env);
 if(!f?.memberId)throw new ApiError(401,"Sign in as the founder.");
 return f.memberId;
}
export async function onRequestGet({request,env}){
 try{
  const founder=await owner(request,env);
  const existing=await env.DB.prepare("SELECT q.member_id id,q.display_name name,q.state,g.referral_code referralCode,COALESCE((SELECT SUM(l.issued_units) FROM referral_credit_lots l WHERE l.agent_id=q.member_id),0)-COALESCE((SELECT SUM(a.units) FROM referral_credit_allocations a WHERE a.agent_id=q.member_id),0) stock,g.state AS agentState FROM staged_agent_applications q LEFT JOIN referral_credit_agents g ON g.agent_id=q.member_id ORDER BY q.state,q.display_name LIMIT 100").bind().all();
  const issuance=await env.DB.prepare("SELECT l.id,l.agent_id AS agentId,l.receipt_reference AS reference,l.issued_units AS units,l.received_kobo AS receivedKobo,l.created_at AS issuedAt,p.display_name AS agentName FROM referral_credit_lots l LEFT JOIN staged_agent_applications p ON p.member_id=l.agent_id ORDER BY l.created_at DESC,l.id LIMIT 30").bind().all();
  return reply({agents:existing.results,issuance:issuance.results,founderId:founder,
   agencyEnabled:env.WEBSITE_AGENT_WORKSPACE_ENABLED==="true",canIssue:env.WEBSITE_AGENT_CREDIT_MUTATIONS_ENABLED==="true"});
 }catch(e){return responseError(e);}
}
export async function onRequestPost({request,env}){
 try{
  const founder=await owner(request,env);
  if(request.headers.get("origin")!==new URL(request.url).origin)throw new ApiError(403,"Use this workspace to change roles or stock.");
  const data=await bodyJson(request);
  if(data.action==="enableFounderAgent"){
   const name=String(data.name||"").trim();
   if(name.length<2||name.length>60)throw new ApiError(400,"Enter an agent display name.");
   const r=await env.DB.batch([
    env.DB.prepare(agentWorkspaceSql.apply).bind(name,founder),
    env.DB.prepare(agentWorkspaceSql.approve).bind(makeAgentReferral(),founder,founder,founder)
   ]);
   const enabled=Number(r[1]?.meta?.changes)===1;
   if(!enabled){
    const prior=await env.DB.prepare("SELECT state FROM referral_credit_agents WHERE agent_id=?").bind(founder).first();
    if(prior?.state!=="active")throw new ApiError(409,"This agent profile is not available for approval.");
   }
   return reply({ok:true});
  }
  if(data.action==="approve"||data.action==="decline"){
   if(!idOk(data.memberId))throw new ApiError(400,"Choose an application.");
   const p=env.DB.prepare(agentWorkspaceSql[data.action]);
   const r=await (data.action==="approve"?p.bind(makeAgentReferral(),founder,data.memberId,founder):p.bind(founder,data.memberId,founder)).run();
   if(Number(r.meta?.changes)!==1)throw new ApiError(409,"This application is no longer awaiting a decision.");
   return reply({ok:true});
  }
  if(data.action==="issue"){
   if(env.WEBSITE_AGENT_CREDIT_MUTATIONS_ENABLED!=="true")throw new ApiError(403,"Live stock issuance is disabled.");
   const {agentId,reference,units,receivedKobo}=data;
   if(!idOk(agentId)||typeof reference!=="string"||!/^[a-z0-9_-]{3,65}$/i.test(reference)||!Number.isSafeInteger(units)||units<=0||units>1000000||!Number.isSafeInteger(receivedKobo)||receivedKobo<0||(founder===agentId?receivedKobo!==0:receivedKobo===0))throw new ApiError(400,"Check the agent, stock amount, and verified receipt reference.");
   const receipt=()=>env.DB.prepare("SELECT id,agent_id AS agentId,founder_id AS founderId,receipt_reference AS reference,received_kobo AS receivedKobo,issued_units AS units FROM referral_credit_lots WHERE receipt_reference=?").bind(reference).first();
   const matching=saved=>{
    if(saved.agentId!==agentId||saved.founderId!==founder||saved.receivedKobo!==receivedKobo||saved.units!==units)throw new ApiError(409,"That receipt was already recorded with different details.");
    const {id,reference}=saved;
    return {ok:true,receipt:{id,reference,units}};
   };
   const prior=await receipt();
   if(prior)return reply(matching(prior));
   try{
    const issued=await env.DB.prepare("INSERT INTO referral_credit_lots(id,agent_id,founder_id,receipt_reference,received_kobo,issued_units) SELECT ?,a.agent_id,?,?,?,? FROM referral_credit_agents a JOIN members m ON m.id=a.agent_id WHERE a.agent_id=? AND a.state='active' AND (m.status='active' OR (m.id=? AND m.status='pending'))")
     .bind(crypto.randomUUID(),founder,reference,receivedKobo,units,agentId,founder).run();
    if(issued.meta.changes!==1)throw new ApiError(409,"The verified agent account is unavailable.");
   }catch(e){
    const saved=await receipt();
    if(saved)return reply(matching(saved));
    if(/inactive agent/i.test(String(e)))throw new ApiError(409,"The verified agent account is unavailable.");
    throw e;
   }
   const saved=await receipt();
   if(!saved)throw new ApiError(503,"Issuance could not be confirmed. Retry using the same receipt reference.");
   return reply(matching(saved));
  }
  throw new ApiError(400,"Choose a workspace action.");
 }catch(e){return responseError(e);}
}
