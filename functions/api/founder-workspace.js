import {unseal} from "../_lib/private.js";
import {directConnectionsEnabled} from "../_lib/founder-direct-connections.js";
import {ApiError,bodyJson,responseError} from "../_lib/auth.js";
import {founderCreditState} from "../_lib/founder-credits.js";
import {founderAccess} from "../_lib/founder-access.js";
import {directoryPortrait,founderMediaSummaries,founderMediaList,founderMediaPlayback,requireFounderMediaOrigin,setFounderMediaFlag} from "../_lib/founder-member-media.js";
import {agentOnboardingStatus,prepareAgentOnboardingLink} from "../_lib/agent-onboarding-links.js";
import {agentWorkspaceSql,makeAgentReferral} from "../_lib/agent-workspace.js";
const stockEnabled=env=>!directConnectionsEnabled(env)&&(env.WEBSITE_FOUNDER_STOCK_ENABLED==="true"||env.WEBSITE_AGENT_CREDIT_MUTATIONS_ENABLED==="true");
const reply=data=>Response.json(data,{headers:{"cache-control":"no-store"}});
const requestIdOk=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const idOk=x=>typeof x==="string"&&/^[A-Za-z0-9_:-]{1,120}$/.test(x);
async function owner(request,env){
 if(request.headers.has("authorization"))throw new ApiError(401,"Sign in as the founder.");
 const f=await founderAccess(request,env);
 if(!f?.memberId)throw new ApiError(401,"Sign in as the founder.");
 return f.memberId;
}
export async function onRequestGet({request,env}){
 try{
  const founder=await owner(request,env);
  const params=new URL(request.url).searchParams;
  if(params.has("portrait")){
   requireFounderMediaOrigin(request);
   return await directoryPortrait(request,env,founder,params.get("portrait"),params.get("kind"),()=>owner(request,env));
  }
  const mediaAnchor=params.get("memberMedia");
  if(mediaAnchor!==null){
   requireFounderMediaOrigin(request);
   const anchorSource=params.get("anchorSource"),item=params.get("item"),itemSource=params.get("itemSource");
   if(item!==null)return await founderMediaPlayback(request,env,founder,{anchorSource,anchorId:mediaAnchor,source:itemSource,id:item},()=>owner(request,env));
   return Response.json(await founderMediaList(env,founder,anchorSource,mediaAnchor,params.get("mediaPage")),{headers:{"cache-control":"private, no-store","cross-origin-resource-policy":"same-origin","referrer-policy":"no-referrer"}});
  }
  // These are read-only views behind the same founder session check as the workspace.
  const memberPage=params.get("memberPage");
  if(memberPage!==null){
   const group=params.get("gender")??"all";
   if(!/^\d{1,6}$/.test(memberPage)||!["all","female","male","nonbinary","undeclared"].includes(group))throw new ApiError(400,"Choose a valid member view.");
   requireFounderMediaOrigin(request);
   // Administrative directory only. Media references are opaque and go
   // through this same founder gate; no account subject, provider handle,
   // contact detail or identity document is returned.
   // Member discovery and verification permissions remain unchanged.
   const term=(params.get("q")||"").trim().slice(0,60).toLowerCase();
   const ready=params.get("ready")==="1";
   const directory=`WITH directory AS (
    SELECT m.id,COALESCE(NULLIF(TRIM(p.public_name),''),'Unnamed member') AS name,
    CASE WHEN p.gender IN ('female','male','nonbinary') THEN p.gender ELSE 'undeclared' END AS gender,
    p.age_years AS age,p.city,p.area,p.visibility,
    CASE WHEN p.visibility='discovery' AND m.adult_assurance_status='passed' AND m.status='active' THEN (SELECT group_concat(intent_id,',') FROM member_intents i WHERE i.member_id=m.id AND i.enabled=1) END AS interests,
    m.status,m.created_at AS registeredAt,m.adult_assurance_status AS ageStatus,
    (m.telegram_user_id IS NOT NULL) AS telegramLinked
    FROM members m LEFT JOIN member_profiles p ON p.member_id=m.id
    WHERE m.id<>?1 AND m.status<>'deleted'
    AND (?2='' OR instr(lower(coalesce(p.public_name,'')||' '||coalesce(p.city,'')||' '||coalesce(p.area,'')),?2)>0)
    AND (?3=0 OR (p.visibility='discovery' AND m.status='active' AND m.adult_assurance_status='passed' AND p.age_years>=18))
   )`;
   const counts=await env.DB.prepare(directory+" SELECT gender,COUNT(*) AS n FROM directory GROUP BY gender").bind(founder,term,Number(ready)).all();
   const totals={female:0,male:0,nonbinary:0,undeclared:0};
   for(const row of counts.results)totals[row.gender]=Number(row.n);
   const total=group==="all"?Object.values(totals).reduce((a,b)=>a+b,0):totals[group];
   const page=Math.min(Number(memberPage),Math.max(0,Math.ceil(total/20)-1));
   const rows=await env.DB.prepare(directory+" SELECT * FROM directory WHERE (?4='all' OR gender=?4) ORDER BY registeredAt DESC,id LIMIT 20 OFFSET ?5").bind(founder,term,Number(ready),group,page*20).all();
   const ids=rows.results.map(r=>r.id), marks=ids.map(()=>"?").join(",");
   if(ids.length){
    const extras=async(db,query,apply)=>{
     if(!db)return;
     try{const data=await db.prepare(query).bind(...ids).all();
      for(const item of data.results){const row=rows.results.find(r=>r.id===item.member_id);if(row)apply(row,item)}
     }catch(err){if(!/no such (table|column)/i.test(String(err)))console.warn("directory_optional_lookup_failed")}
    };
    const contacts=await Promise.resolve().then(()=>env.DB.prepare(`SELECT s.member_id,m.telegram_user_id,c.phone_encrypted,c.phone_iv FROM review_sharing s JOIN members m ON m.id=s.member_id LEFT JOIN member_private_contacts c ON c.member_id=s.member_id WHERE s.contacts=1 AND m.status IN ('active','pending') AND s.member_id IN (${marks})`).bind(...ids).all()).catch(()=>({results:[]}));
    for(const c of contacts.results){
     const row=rows.results.find(r=>r.id===c.member_id);
     if(!row)continue;
     row.telegramId=c.telegram_user_id;
     if(c.phone_encrypted)row.phone=await unseal(env,c.phone_encrypted,c.phone_iv).catch(()=>null);
    }
    await Promise.all([
     extras(env.DB,`SELECT member_id,ref,consent_ms FROM member_directory_portraits WHERE member_id IN (${marks})`,(r,d)=>{
      if(["pending","active"].includes(r.status)&&r.ageStatus!=="failed"&&(d.consent_ms||r.telegramLinked)){r.portraitRef=d.ref;r.hasPortrait=!!d.consent_ms}
     }),
     extras(env.DB,`SELECT member_id,state_region,local_government FROM member_profiles WHERE member_id IN (${marks})`,(r,d)=>{r.region=d.state_region;r.lga=d.local_government}),
     extras(env.DB,`SELECT member_id FROM manual_age_reviews WHERE state='pending' AND submitted>(unixepoch()-604800)*1000 AND member_id IN (${marks})`,r=>{if(r.ageStatus!=="passed")r.ageStatus="pending"}),
     extras(env.CROWN_BUILD_WAVE_DB,`SELECT e.member_id,e.photo_key,e.display_name FROM crown_entries e JOIN crown_rounds r ON r.id=e.round_id JOIN crown_direct_entry_consents c ON c.round_id=e.round_id AND c.slug=e.slug
      WHERE e.approved_ms IS NOT NULL AND e.withdrawn_ms IS NULL AND e.consent_ms IS NOT NULL AND r.enabled=1 AND e.member_id IN (${marks}) ORDER BY r.opens_ms`,(r,d)=>{if(r.ageStatus==="passed"&&r.status==="active"){r.crownPhoto=d.photo_key;if(r.name==="Unnamed member")r.name=d.display_name}})
    ]);
   }
   let summaries,mediaUnavailable=false;
   try{summaries=await founderMediaSummaries(env,founder,rows.results.map(r=>r.id));}
   catch(e){
    // The directory still works on older staged schemas; never pretend that
    // a failed optional lookup is a confirmed empty member album.
    if(!/no such (table|column)/i.test(String(e)))throw e;
    summaries=new Map();mediaUnavailable=true;
   }
   return Response.json({total,page,totals,mediaUnavailable,members:rows.results.map(({id,...r})=>({...r,media:summaries.get(id)??{count:0,anchor:null,photo:null}}))},{headers:{"cache-control":"no-store","cross-origin-resource-policy":"same-origin","referrer-policy":"no-referrer"}});
  }
  const fundingPage=params.get("fundingPage");
  if(fundingPage!==null){
   if(!/^\d{1,7}$/.test(fundingPage))throw new ApiError(400,"Choose a valid funding page.");
   const search=(params.get("fundingQuery")??"").trim(), filter=params.get("fundingStatus")??"pending";
   if(search.length>100||!["pending","all"].includes(filter))throw new ApiError(400,"Choose a valid funding search.");
   const rowsSql=`WITH requests AS (
    SELECT r.id,r.units,r.agent_id AS agentId,COALESCE(a.display_name,'Agent') AS agentName,r.created_at AS createdAt,f.receipt_id AS receiptId,
    COALESCE(NULLIF(p.public_name,''),'Member') AS memberName,
    CASE WHEN f.receipt_id IS NOT NULL THEN 'fulfilled' WHEN r.cancelled_at IS NOT NULL THEN 'cancelled'
     WHEN a.agent_id IS NULL OR l.member_id IS NULL OR coalesce(m.status,'')<>'active' THEN 'unavailable' ELSE 'pending' END AS state
    FROM website_topup_requests r LEFT JOIN website_verified_credit_agents a ON a.agent_id=r.agent_id
    LEFT JOIN referral_credit_members l ON l.member_id=r.member_id AND l.agent_id=r.agent_id
    LEFT JOIN members m ON m.id=r.member_id LEFT JOIN member_profiles p ON p.member_id=r.member_id
    LEFT JOIN website_topup_fulfilments f ON f.request_id=r.id
   )`;
   const where=" WHERE (?1='all' OR state='pending') AND (?2='' OR instr(lower(id),lower(?2))>0 OR instr(lower(memberName),lower(?2))>0 OR instr(lower(agentName),lower(?2))>0 OR instr(lower(coalesce(receiptId,'')),lower(?2))>0)";
   const count=await env.DB.prepare(rowsSql+" SELECT COUNT(*) AS count FROM requests"+where).bind(filter,search).first();
   const total=Number(count?.count??0),page=Math.min(Number(fundingPage),Math.max(0,Math.ceil(total/5)-1));
   const rows=await env.DB.prepare(rowsSql+` SELECT *,
     COALESCE((SELECT SUM(s.available) FROM website_agent_lot_stock s WHERE s.agent_id=requests.agentId),0) AS stock,
     (agentId=?3) AS assignedToFounder FROM requests`+where+" ORDER BY (state='pending') DESC,createdAt DESC,id LIMIT 5 OFFSET ?4").bind(filter,search,founder,page*5).all();
   return reply({total,page,requests:rows.results});
  }
  const pendingPage=params.get("pendingPage"),applicationId=params.get("application");
  if(pendingPage!==null&&applicationId!==null)throw new ApiError(400,"Choose one application view.");
  if(applicationId!==null){
   if(!idOk(applicationId))throw new ApiError(400,"Choose an application.");
   const application=await env.DB.prepare("SELECT member_id id,display_name name,state FROM staged_agent_applications WHERE member_id=?").bind(applicationId).first();
   if(!application)throw new ApiError(404,"This application could not be found.");
   return reply({application:{...application,onboarding:application.state==="approved"?await agentOnboardingStatus(env,applicationId):null}});
  }
  if(pendingPage!==null){
   if(!/^\d{1,7}$/.test(pendingPage))throw new ApiError(400,"Choose a valid application page.");
   const count=await env.DB.prepare("SELECT COUNT(*) AS count FROM staged_agent_applications WHERE state='pending'").bind().first();
   const pendingCount=Number(count?.count??0);
   const page=Math.min(Number(pendingPage),Math.max(0,Math.ceil(pendingCount/5)-1));
   const applications=await env.DB.prepare("SELECT member_id id,display_name name,state FROM staged_agent_applications WHERE state='pending' ORDER BY display_name COLLATE NOCASE,member_id LIMIT 5 OFFSET ?").bind(page*5).all();
   return reply({pendingCount,page,applications:applications.results});
  }
  const search=(params.get("agentSearch")??params.get("agentQuery")??"").trim();
  if(search.length>60)throw new ApiError(400,"Use a shorter agent name.");
  const [existing,issuance,allocation,founderAgent,pending,firstPending,founderCredits,funding]=await Promise.all([
   env.DB.prepare("SELECT q.member_id id,q.display_name name,q.state,g.referral_code referralCode,COALESCE((SELECT SUM(s.available) FROM website_agent_lot_stock s WHERE s.agent_id=q.member_id),0) stock,g.state AS agentState FROM staged_agent_applications q LEFT JOIN referral_credit_agents g ON g.agent_id=q.member_id ORDER BY q.state,q.display_name LIMIT 100").bind().all(),
   env.DB.prepare("SELECT l.id,l.agent_id AS agentId,l.receipt_reference AS reference,l.issued_units AS units,l.received_kobo AS receivedKobo,l.created_at AS issuedAt,p.display_name AS agentName,CASE WHEN l.receipt_reference LIKE 'founder-direct:%' THEN 'founder_fulfilment' ELSE 'stock' END AS kind FROM referral_credit_lots l LEFT JOIN staged_agent_applications p ON p.member_id=l.agent_id ORDER BY l.created_at DESC,l.id LIMIT 30").bind().all(),
   env.DB.prepare("SELECT a.agent_id AS id,a.display_name AS name,'approved' AS state,'active' AS agentState,COALESCE((SELECT SUM(s.available) FROM website_agent_lot_stock s WHERE s.agent_id=a.agent_id),0) AS stock FROM website_verified_credit_agents a WHERE a.agent_id<>? AND instr(lower(a.display_name),lower(?))>0 ORDER BY a.display_name COLLATE NOCASE,a.agent_id LIMIT 20").bind(founder,search).all(),
   env.DB.prepare("SELECT 1 AS approved FROM website_verified_credit_agents WHERE agent_id=?").bind(founder).first(),
   env.DB.prepare("SELECT COUNT(*) AS count FROM staged_agent_applications WHERE state='pending'").bind().first(),
   env.DB.prepare("SELECT member_id id,display_name name,state FROM staged_agent_applications WHERE state='pending' ORDER BY display_name COLLATE NOCASE,member_id LIMIT 1").bind().first(),
   founderCreditState(env,founder),
   env.DB.prepare(`SELECT COUNT(*) AS total,COALESCE(SUM(CASE WHEN r.agent_id=? THEN 1 ELSE 0 END),0) AS assigned
    FROM website_topup_requests r JOIN website_verified_credit_agents a ON a.agent_id=r.agent_id
    JOIN referral_credit_members l ON l.member_id=r.member_id AND l.agent_id=r.agent_id
    JOIN members m ON m.id=r.member_id AND m.status='active'
    WHERE r.cancelled_at IS NULL AND NOT EXISTS(SELECT 1 FROM website_topup_fulfilments f WHERE f.request_id=r.id)`).bind(founder).first(),
  ]);
  return reply({founderCredits,...(directConnectionsEnabled(env)?{directConnections:true}:{}),funding:{total:Number(funding?.total??0),assigned:Number(funding?.assigned??0)},pendingCount:Number(pending?.count??0),firstPending:firstPending??null,agents:existing.results,allocationAgents:allocation.results,issuedRateKobo:50,issuance:issuance.results,founderId:founder,
   founderDirect:!!founderAgent&&stockEnabled(env),agencyEnabled:env.WEBSITE_AGENT_WORKSPACE_ENABLED==="true",canIssue:stockEnabled(env)});
 }catch(e){return responseError(e);}
}
export async function onRequestPost({request,env}){
 try{
  const founder=await owner(request,env);
  if(request.headers.get("origin")!==new URL(request.url).origin)throw new ApiError(403,"Use this workspace to change roles or stock.");
  const data=await bodyJson(request);
  if(data.action==="setMemberMediaFlag"){
   requireFounderMediaOrigin(request);
   return reply(await setFounderMediaFlag(env,founder,data));
  }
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
  if(data.action==="prepareOnboardingLink"){
   if(!idOk(data.memberId))throw new ApiError(400,"Choose an agent.");
   return reply({onboarding:await prepareAgentOnboardingLink(env,data.memberId)});
  }
  if(data.action==="approve"||data.action==="decline"){
   if(!idOk(data.memberId))throw new ApiError(400,"Choose an application.");
   const p=env.DB.prepare(agentWorkspaceSql[data.action]);
   const approving=data.action==="approve";
   await (approving?p.bind(makeAgentReferral(),founder,data.memberId,founder):p.bind(founder,data.memberId,founder)).run();
   // Approval triggers create the agent and referral alias. A change count
   // cannot distinguish those writes from a replay of a saved decision.
   const saved=await env.DB.prepare(`SELECT p.state,a.agent_id AS agent
    FROM staged_agent_applications p
    LEFT JOIN referral_credit_agents a ON a.agent_id=p.member_id AND a.referral_code=p.referral_code
    WHERE p.member_id=? AND p.decided_by=? AND EXISTS(SELECT 1 FROM staged_founder_roles WHERE member_id=?)`).bind(data.memberId,founder,founder).first();
   if(saved?.state!==(approving?"approved":"declined"))throw new ApiError(409,"The application status has changed. Check the saved decision.");
   if(approving&&!saved.agent)throw new ApiError(409,"Approval saved. The agent account needs attention.");
   return reply({ok:true,state:saved.state});
  }
  if(data.action==="issue"||data.action==="allocate"){
   if(!stockEnabled(env))throw new ApiError(403,"Live stock issuance is disabled.");
   const {agentId,units}=data;
   const direct=data.action==="allocate";
   if(!idOk(agentId)||!Number.isSafeInteger(units)||units<=0||units>1000000)
    throw new ApiError(400,"Choose an active agent and enter whole credits from 1 to 1,000,000.");
   if(direct&&(!requestIdOk(data.requestId)||data.paymentRecorded!==true||agentId===founder))
    throw new ApiError(400,"Record the payment received for another approved agent.");
   const reference=direct?"agent-stock:"+data.requestId:data.reference;
   // Standard wholesale rate: 30,000 units for ₦15,000. This never takes money.
   const receivedKobo=direct?units*50:data.receivedKobo;
   if(!direct&&(typeof reference!=="string"||!/^[a-z0-9_-]{3,65}$/i.test(reference)||!Number.isSafeInteger(receivedKobo)||receivedKobo<0||(founder===agentId?receivedKobo!==0:receivedKobo===0)))
    throw new ApiError(400,"Check the verified receipt reference and amount paid.");
   const receipt=()=>env.DB.prepare("SELECT id,agent_id AS agentId,founder_id AS founderId,receipt_reference AS reference,received_kobo AS receivedKobo,issued_units AS units FROM referral_credit_lots WHERE receipt_reference=?").bind(reference).first();
   const matching=saved=>{
    if(saved.agentId!==agentId||saved.founderId!==founder||saved.receivedKobo!==receivedKobo||saved.units!==units)throw new ApiError(409,"That receipt was already recorded with different details.");
    const {id,reference}=saved;
    return {ok:true,receipt:{id,reference,units}};
   };
   const prior=await receipt();
   if(prior)return reply(matching(prior));
   try{
    const issued=await env.DB.prepare("INSERT INTO referral_credit_lots(id,agent_id,founder_id,receipt_reference,received_kobo,issued_units) SELECT ?,a.agent_id,?,?,?,? FROM website_verified_credit_agents a WHERE a.agent_id=?")
     .bind(crypto.randomUUID(),founder,reference,receivedKobo,units,agentId).run();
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
