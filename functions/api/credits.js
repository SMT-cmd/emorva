import {agentAssistantEnabled,invitationLinks} from "../_lib/telegram-agent-assistant.js";
import {namedRecruitmentEnabled} from "../_lib/agent-recruitment-links.js";
import {validPublicAgentSlug} from "../../shared/agent-public-slug.js";
import {directConnectionsEnabled} from "../_lib/founder-direct-connections.js";
import {ApiError,bodyJson,responseError} from "../_lib/auth.js";
import {sameOrigin} from "../_lib/telegram-web-session.js";
import {getWebsiteMember} from "../_lib/website-member.js";
import {contactInput,contactLinks} from "../_lib/agent-contact-links.js";
import {agentOnboardingStatus,prepareAgentOnboardingLink} from "../_lib/agent-onboarding-links.js";
import {agentWorkspaceSql} from "../_lib/agent-workspace.js";
import {founderCreditState} from "../_lib/founder-credits.js";
import {websiteBalanceSql} from "../_lib/web-credit-recovery.js";

const headers={"cache-control":"private, no-store","vary":"Cookie","referrer-policy":"no-referrer"};
const reply=value=>Response.json(value,{headers});
const replyError=error=>{
 const response=responseError(error);
 for(const [name,value] of Object.entries(headers))response.headers.set(name,value);
 return response;
};
const founderStockEnabled=env=>!directConnectionsEnabled(env)&&(env.WEBSITE_FOUNDER_STOCK_ENABLED==="true"||env.WEBSITE_AGENT_CREDIT_MUTATIONS_ENABLED==="true");
const live=env=>!directConnectionsEnabled(env)&&env.WEBSITE_AGENT_CREDIT_MUTATIONS_ENABLED==="true";
const uuid=value=>typeof value==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
const agentId=value=>typeof value==="string"&&/^[A-Za-z0-9_:-]{1,120}$/.test(value);
const ref=value=>typeof value==="string"&&/^[A-Za-z0-9_-]{3,65}$/.test(value);
const amount=value=>Number.isSafeInteger(value)&&value>0&&value<=1000000;
const query=(env,sql,...values)=>env.DB.prepare(sql).bind(...values);
const contactUpsert=" ON CONFLICT(member_id) DO UPDATE SET whatsapp=excluded.whatsapp,telegram=excluded.telegram";
const requestsSql="SELECT r.id,r.units,r.created_at AS createdAt, CASE WHEN f.receipt_id IS NOT NULL THEN 'fulfilled' WHEN r.cancelled_at IS NOT NULL THEN 'cancelled' ELSE 'requested' END AS state, f.receipt_id AS receiptId,f.created_at AS fulfilledAt FROM website_topup_requests r LEFT JOIN website_topup_fulfilments f ON f.request_id=r.id";
const byRequest=(env,id,member,key)=>query(env,requestsSql+" WHERE r.id=? AND r."+key+"=?",id,member).first();
const assertRequest=(existing,units)=>{
 if(!existing||existing.units!==units)throw new ApiError(409,"This request reference already has a different amount.");
 return existing;
};
async function principal(request,env){
 if(env.WEBSITE_AGENT_WORKSPACE_ENABLED!=="true")throw new ApiError(404,"Website credits are unavailable.");
 if(request.headers.has("authorization"))throw new ApiError(401,"Sign in on the standalone website.");
 const member=await getWebsiteMember(request,env);
 if(!member||!["active","pending"].includes(member.status))throw new ApiError(401,"Sign in on the standalone website.");
 return member;
}
async function readWorkspace(env,member,focusRequest="",search=""){
 const id=member.id;
 const [application,currentAgent,selected,available,balance,yours,founderCredits]=await Promise.all([
  query(env,"SELECT display_name AS name,state FROM staged_agent_applications WHERE member_id=?",id).first(),
  query(env,"SELECT a.referral_code AS referralCode,c.whatsapp,c.telegram,COALESCE(SUM(s.available),0) AS stock,EXISTS(SELECT 1 FROM staged_founder_roles f WHERE f.member_id=a.agent_id) AS founder FROM website_verified_credit_agents a LEFT JOIN website_agent_contact_channels c ON c.member_id=a.agent_id LEFT JOIN website_agent_lot_stock s ON s.agent_id=a.agent_id WHERE a.agent_id=? GROUP BY a.agent_id",id).first(),
  query(env,"SELECT l.agent_id AS id,a.display_name AS name,a.referral_code IS NOT NULL AS active,c.whatsapp,c.telegram FROM referral_credit_members l LEFT JOIN website_verified_credit_agents a ON a.agent_id=l.agent_id LEFT JOIN website_agent_contact_channels c ON c.member_id=a.agent_id WHERE l.member_id=?",id).first(),
  query(env,"SELECT agent_id AS id,display_name AS name FROM website_verified_credit_agents WHERE agent_id<>? ORDER BY display_name,agent_id LIMIT 100",id).all(),
  query(env,websiteBalanceSql,id).first(),
  query(env,requestsSql+" WHERE r.member_id=?1 AND (?2='' OR instr(lower(r.id),lower(?2))>0 OR instr(lower(coalesce(f.receipt_id,'')),lower(?2))>0) ORDER BY r.created_at DESC,r.id LIMIT 30",id,search).all(),
  founderCreditState(env,id)
 ]);
 const queue=currentAgent
  ? (await query(env,requestsSql.replace("SELECT r.id", "SELECT COALESCE(NULLIF(p.public_name, ''), 'Member') AS memberName,r.id")+" JOIN website_verified_credit_agents a ON a.agent_id=r.agent_id LEFT JOIN member_profiles p ON p.member_id=r.member_id WHERE r.agent_id=?1 AND (?3='' OR instr(lower(r.id),lower(?3))>0 OR instr(lower(coalesce(p.public_name,'')),lower(?3))>0 OR instr(lower(coalesce(f.receipt_id,'')),lower(?3))>0) ORDER BY (r.id=?2) DESC,(f.receipt_id IS NULL AND r.cancelled_at IS NULL) DESC,r.created_at DESC,r.id LIMIT 50",id,focusRequest,search).all()).results
  : [];
 const canTopUp=live(env)&&member.status==="active"&&!founderCredits.founder;
 const memberAgent=selected?{id:selected.id,name:selected.name,active:selected.active,
  contacts:canTopUp&&selected.active?contactLinks(selected):{whatsapp:null,telegram:null}}:null;
 const onboarding=application?.state==="approved"?await agentOnboardingStatus(env,id):null;
 const agentTelegramAssistant=application?.state==="approved"&&agentAssistantEnabled(env)&&invitationLinks(onboarding)?{telegramLinked:!!member.telegram_user_id}:undefined;
 return {application,onboarding,...(agentTelegramAssistant?{agentTelegramAssistant}:{}),namedAgentLinks:namedRecruitmentEnabled(env),founderCredits,...(directConnectionsEnabled(env)?{directConnections:true}:{}),currentAgent:currentAgent?{...currentAgent,directIssue:founderStockEnabled(env)&&currentAgent.founder===1}:null,selected:memberAgent,agents:selected?[]:available.results,balance:Number(balance.balance),requests:yours.results,queue,canTopUp,canFulfil:live(env)&&!!currentAgent};
}
export async function onRequestGet({request,env}){
 try{
  const params=new URL(request.url).searchParams;
  const focus=params.get("request"),search=(params.get("q")??"").trim();
  if(search.length>100)throw new ApiError(400,"Search using 100 characters or fewer.");
  if(focus!==null&&!uuid(focus))throw new ApiError(400,"Choose a valid top-up request.");
  return reply(await readWorkspace(env,await principal(request,env),focus??"",search));
 }
 catch(error){return replyError(error);}
}
export async function onRequestPost({request,env}){
 try{
  const member=await principal(request,env);
  sameOrigin(request);
  const data=await bodyJson(request,1000);
  if(data.action==="prepareOnboardingLink")return reply({onboarding:await prepareAgentOnboardingLink(env,member.id)});
  if(data.action==="apply"){
   const name=typeof data.name==="string"?data.name.trim():"";
   if(name.length<2||name.length>60)throw new ApiError(400,"Enter an agent display name.");
   const {whatsapp,telegram}=contactInput(data);
   const named=namedRecruitmentEnabled(env),slug=name.toLowerCase().replaceAll(" ","-");
   if(named&&!validPublicAgentSlug(slug))throw new ApiError(400,"Choose a matchmaking name of 3–40 letters, numbers or single spaces/hyphens, starting with a letter. Avoid reserved names.");
   const apply=named?query(env,agentWorkspaceSql.applyNamed,name,member.id,slug):query(env,agentWorkspaceSql.apply,name,member.id);
   if(whatsapp||telegram)await env.DB.batch([apply,query(env,
    "INSERT INTO website_agent_contact_channels(member_id,whatsapp,telegram) SELECT member_id,?,? FROM staged_agent_applications WHERE member_id=? AND state='pending' AND changes()=1 ON CONFLICT(member_id) DO NOTHING",
    whatsapp,telegram,member.id)]);
   else await apply.run();
   const state=await readWorkspace(env,member);
   if(named&&!state.application)throw new ApiError(409,"This matchmaking name is unavailable. Choose another name.");
   return reply(state);
  }
  if(data.action==="set_agent_contacts"){
   const {whatsapp,telegram}=contactInput(data);
   const saved=await query(env,"INSERT INTO website_agent_contact_channels(member_id,whatsapp,telegram) SELECT agent_id,?,? FROM website_verified_credit_agents WHERE agent_id=?"+contactUpsert,whatsapp,telegram,member.id).run();
   if(saved.meta?.changes!==1)throw new ApiError(403,"Only approved agents can change their contact details.");
   return reply(await readWorkspace(env,member));
  }
  if(data.action==="select"){
   if(!agentId(data.agentId))throw new ApiError(400,"Choose a verified agent.");
   await query(env,"INSERT INTO referral_credit_members(member_id,agent_id) SELECT m.id,a.agent_id FROM members m CROSS JOIN website_verified_credit_agents a WHERE m.id=? AND m.status IN ('active','pending') AND m.id<>a.agent_id AND a.agent_id=? ON CONFLICT(member_id) DO NOTHING",member.id,data.agentId).run();
   const selected=await query(env,"SELECT a.agent_id FROM referral_credit_members l JOIN website_verified_credit_agents a ON a.agent_id=l.agent_id WHERE l.member_id=? AND a.agent_id=?",member.id,data.agentId).first();
   if(!selected)throw new ApiError(409,"This agent is unavailable or your account already has an assigned agent.");
   return reply(await readWorkspace(env,member));
  }
  if(!uuid(data.requestId))throw new ApiError(400,"Choose a valid top-up request.");
  if(data.action==="request"){
   const founder=await founderCreditState(env,member.id);
   if(founder.founder)throw new ApiError(409,founder.unlimited?"Your Founder entitlement already covers your personal usage. No top-up is needed.":"Founder personal credit entitlement is not active yet.");
   if(!live(env))throw new ApiError(403,"Top-ups are disabled.");
   if(!amount(data.units))throw new ApiError(400,"Enter a whole number of credits from 1 to 1,000,000.");
   const previous=await byRequest(env,data.requestId,member.id,"member_id");
   if(previous)return reply({request:assertRequest(previous,data.units)});
   try{
    const saved=await query(env,"INSERT INTO website_topup_requests(id,member_id,agent_id,units) SELECT ?,l.member_id,l.agent_id,? FROM referral_credit_members l JOIN website_verified_credit_agents a ON a.agent_id=l.agent_id WHERE l.member_id=?",data.requestId,data.units,member.id).run();
    if(saved.meta.changes!==1)throw new ApiError(409,"Choose a verified agent before requesting credits.");
   }catch(error){
    const saved=await byRequest(env,data.requestId,member.id,"member_id");
    if(saved)return reply({request:assertRequest(saved,data.units)});
    if(/open top-up already exists/i.test(String(error)))throw new ApiError(409,"Complete or cancel your open top-up before making another.");
    if(/verified assigned agent/i.test(String(error)))throw new ApiError(409,"An active account with a verified agent is required.");
    if(/UNIQUE constraint failed: website_topup_requests.id/i.test(String(error)))throw new ApiError(409,"This request reference is unavailable.");
    throw error;
   }
   return reply({request:await byRequest(env,data.requestId,member.id,"member_id")});
  }
  if(data.action==="cancel"){
   await query(env,"UPDATE website_topup_requests SET cancelled_at=datetime('now') WHERE id=? AND member_id=? AND cancelled_at IS NULL AND NOT EXISTS(SELECT 1 FROM website_topup_fulfilments WHERE request_id=?)",data.requestId,member.id,data.requestId).run();
   const cancelled=await byRequest(env,data.requestId,member.id,"member_id");
   if(cancelled?.state!=="cancelled")throw new ApiError(409,"This top-up is no longer open.");
   return reply({request:cancelled});
  }
  if(data.action==="fulfil"){
   if(!live(env))throw new ApiError(403,"Top-ups are disabled.");
   if(data.reviewed!==true)throw new ApiError(400,"Confirm you reviewed this request.");
   const internal=data.mode==="founder_issue";
   if(internal&&(!founderStockEnabled(env)||!(await founderCreditState(env,member.id)).founder))
    throw new ApiError(403,"Only the Founder can issue credits without an external payment reference.");
   const reference=internal?"founder-issue-"+data.requestId:data.reference;
   if(!ref(reference)||(!internal&&/^founder-issue-/i.test(reference)))throw new ApiError(400,"Enter the receipt or payment reference.");
   const lookup=()=>query(env,"SELECT f.attestation_ref AS reference FROM website_topup_fulfilments f JOIN website_verified_credit_agents a ON a.agent_id=f.agent_id WHERE f.request_id=? AND f.agent_id=?",data.requestId,member.id).first();
   const replay=async saved=>{
    if(saved.reference.toLowerCase()!==reference.toLowerCase())throw new ApiError(409,"This top-up already has a different verified reference.");
    return reply({request:await byRequest(env,data.requestId,member.id,"agent_id")});
   };
   const previous=await lookup();
   if(previous)return await replay(previous);
   try{
    const fulfil=query(env,"INSERT INTO website_topup_fulfilments(request_id,receipt_id,agent_id,attestation_ref) SELECT r.id,?,a.agent_id,? FROM website_topup_requests r JOIN website_verified_credit_agents a ON a.agent_id=r.agent_id WHERE r.id=? AND a.agent_id=? AND r.cancelled_at IS NULL",crypto.randomUUID(),reference,data.requestId,member.id);
    if(!founderStockEnabled(env))await fulfil.run();
    else {
     // For a verified founder acting as the member's own agent, issue only the exact
     // shortfall and consume it in this fulfilment. The batch rolls both back on failure.
     const direct=query(env,`INSERT INTO referral_credit_lots(id,agent_id,founder_id,receipt_reference,received_kobo,issued_units)
      SELECT 'founder-direct:'||r.id,a.agent_id,a.agent_id,'founder-direct:'||r.id,0,
       r.units-(SELECT COALESCE(SUM(s.available),0) FROM website_agent_lot_stock s WHERE s.agent_id=a.agent_id)
      FROM website_topup_requests r JOIN website_verified_credit_agents a ON a.agent_id=r.agent_id
      JOIN staged_founder_roles f ON f.member_id=a.agent_id
      JOIN referral_credit_members l ON l.member_id=r.member_id AND l.agent_id=a.agent_id
      JOIN members m ON m.id=r.member_id AND m.status='active'
      WHERE r.id=? AND a.agent_id=? AND r.cancelled_at IS NULL
      AND NOT EXISTS(SELECT 1 FROM website_topup_fulfilments prev WHERE prev.request_id=r.id)
      AND r.units>(SELECT COALESCE(SUM(s.available),0) FROM website_agent_lot_stock s WHERE s.agent_id=a.agent_id)`,data.requestId,member.id);
     await env.DB.batch([direct,fulfil]);
    }
   }catch(error){
    const saved=await lookup();
    if(saved)return await replay(saved);
    if(/insufficient agent stock/i.test(String(error)))throw new ApiError(409,"Your own available stock is too low for this top-up.");
    if(/UNIQUE constraint failed: website_topup_fulfilments.agent_id/i.test(String(error)))throw new ApiError(409,"That verified reference has already been used.");
    if(/eligible top-up with assigned agent/i.test(String(error)))throw new ApiError(409,"This top-up is no longer available.");
    throw error;
   }
   const saved=await lookup();
   if(!saved)throw new ApiError(404,"Top-up unavailable.");
   return await replay(saved);
  }
  throw new ApiError(400,"Choose a credits action.");
 }catch(error){return replyError(error);}
}
