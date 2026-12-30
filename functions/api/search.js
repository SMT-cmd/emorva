import {agentNetworkEnabled,requireAgentNetwork,networkAssignment,networkReceipt,outsideSurchargeMinor} from "../_lib/agent-network.js";
import {founderCreditState,founderEntitledSql} from "../_lib/founder-credits.js";
import {directConnectionsEnabled} from "../_lib/founder-direct-connections.js";
import {memberBlockingGuardEnabled} from "../_lib/member-blocking.js";
import {memberSession,requireAssured} from "../_lib/member.js";
import {bodyJson,ApiError,responseError} from "../_lib/auth.js";
import {getIntent} from "../_lib/catalog.js";
import {canonicalLga,canonicalState,locationKey} from "../../shared/nigeria-locations.ts";
import {eligibleDiscovery,receiptMemberIds,discoveryReceiptPool,discoveryReceiptGender,discoveryReceiptJson} from "../_lib/discovery-consent.js";
import {withDiscoveryPhotos} from "../_lib/discovery-photo.js";
import {introTelegramRequired} from "../_lib/intro-telegram.js";
import {isStandalone} from "../_lib/website-connections.js";
const reply=x=>Response.json(x,{headers:{"cache-control":"no-store"}});
export async function onRequestPost({request,env}){
 try{
  const m=await memberSession(request,env);requireAssured(m);
  const data=await bodyJson(request),intent=String(data.intent||""),city=String(data.city||"").trim(),minAge=Number(data.minAge||18),maxAge=Number(data.maxAge||80);
  if(data.browse===true){
   if(!directConnectionsEnabled(env)||env.FREE_AVAILABILITY_ENABLED!=="true"||!memberBlockingGuardEnabled(env))throw new ApiError(403,"Browsing is unavailable.");
   const offset=data.offset??0,region=String(data.state||"").trim(),state=region?canonicalState(region):"";
   const lga=data.lga?canonicalLga(state,String(data.lga)):"";
   if((region&&!state)||(data.lga&&!lga)||city.length>60||!Number.isSafeInteger(offset)||offset<0||offset>12000)throw new ApiError(400,"Check your search location.");
   const found=await eligibleDiscovery(env.DB,{intent:"",viewer:m.id,now:new Date().toISOString(),city,state,lga,minAge:18,maxAge:99,freeAvailability:true,blocking:true,telegramRequired:introTelegramRequired(env),browseOffset:offset});
   return reply({profiles:found.slice(0,12).map(({name,age,city})=>({name,age,city})),more:found.length>12});
  }
  const gender=data.gender===undefined?"any":data.gender;
  if(!["any","female","male","nonbinary"].includes(gender))throw new ApiError(400,"Choose a valid person preference.");
  const network=agentNetworkEnabled(env);requireAgentNetwork(env);
  const pool=data.pool===undefined?(network?"own_agent":"explore"):data.pool;
  if(!(network?["own_agent","cross_agent"]:["explore","own_agent"]).includes(pool))throw new ApiError(400,"Choose a valid search pool.");
  if(network&&pool==="cross_agent"&&data.confirmCrossNetwork!==true)throw new ApiError(400,"Confirm that an outside-network connection costs ₦2,000 extra. Search is free.");
  if(network&&!await networkAssignment(env,m.id))throw new ApiError(409,"Choose your original agent before discovering people.");
  const optionalText=(value)=>value===undefined?"":typeof value==="string"?value.trim():null;
  const suppliedState=optionalText(data.state),suppliedLga=optionalText(data.lga),area=optionalText(data.area);
  const state=suppliedState?canonicalState(suppliedState):"";
  const lga=suppliedLga?canonicalLga(state,suppliedLga):"";
  if(suppliedState===null||suppliedLga===null||area===null||suppliedState.length>60||suppliedLga.length>60||area.length>60||
   (suppliedState&&!state)||(suppliedLga&&!lga)||(area&&locationKey(area).length<2)||
   [city,state,area].some(value=>value.length===1)||
   !getIntent(intent)||city.length>60||!Number.isInteger(minAge)||!Number.isInteger(maxAge)||minAge<18||maxAge>99||minAge>maxAge)throw new ApiError(400,"Invalid search filters.");
  const key=String(request.headers.get("idempotency-key")||"");
  if(!/^[a-zA-Z0-9-]{16,80}$/.test(key))throw new ApiError(400,"Search request ID required.");
  const filters={intent,viewer:m.id,now:new Date().toISOString(),city,state,lga,area,minAge,maxAge,gender,pool,freeAvailability:env.FREE_AVAILABILITY_ENABLED==="true",blocking:memberBlockingGuardEnabled(env),telegramRequired:introTelegramRequired(env),network};
  const findReceipt=()=>env.DB.prepare("SELECT intent_id,results_json,units FROM search_requests WHERE id=? AND member_id=?").bind(key,m.id).first();
  const showPhotos=matches=>isStandalone(request)?withDiscoveryPhotos(env,matches,key):matches;
  const replay=async(receipt)=>{
   if(receipt.intent_id!==intent||discoveryReceiptGender(receipt.results_json)!==gender||discoveryReceiptPool(receipt.results_json)!==pool||(network&&networkReceipt(receipt.results_json)!==pool))throw new ApiError(409,"Use a new search request when changing the connection type or search pool.");
   const matches=await eligibleDiscovery(env.DB,{...filters,now:new Date().toISOString()},receiptMemberIds(receipt.results_json));
   return reply({matches:await showPhotos(matches),creditsUsed:network?0:receipt.units,replayed:true,...(network?{searchReceipt:key,searchPool:pool,outsideSurchargeMinor:pool==="cross_agent"?outsideSurchargeMinor:0}:{})});
  };
  const cached=await findReceipt();
  if(cached)return await replay(cached);
  const matches=await eligibleDiscovery(env.DB,filters);
  const resultsJson=discoveryReceiptJson(matches,pool,network,gender);
  const direct=directConnectionsEnabled(env);
  const {unlimited}=direct?{unlimited:false}:await founderCreditState(env,m.id);
  const nominal=matches.length?5:0;
  const cost=direct||unlimited?0:nominal;
  const wallet=direct?null:await env.DB.prepare("SELECT balance FROM wallets WHERE member_id=? AND kind='search'").bind(m.id).first();
  if(!direct&&!unlimited&&Number(wallet?.balance||0)<cost)throw new ApiError(402,"No free search credits remaining this month.");
  try{
    if(direct){
     const written=await env.DB.prepare("INSERT INTO search_requests(id,member_id,intent_id,units,results_json) SELECT ?,m.id,?,0,? FROM members m WHERE m.id=? AND m.status='active' AND m.adult_assurance_status='passed'").bind(key,intent,resultsJson,m.id).run();
     if(written.meta?.changes!==1)throw new ApiError(403,"Adult-age assurance is required before matching.");
    }else if(unlimited){
     // The search receipt is retained at zero debit, with eligibility checked
     // again at the actual write. No synthetic wallet top-up is issued.
     const written=await env.DB.prepare(`INSERT INTO search_requests(id,member_id,intent_id,units,results_json)
      SELECT ?,m.id,?,0,? FROM members m WHERE m.id=? AND m.status='active' AND m.adult_assurance_status='passed' AND ${founderEntitledSql("m.id")}`).bind(key,intent,resultsJson,m.id).run();
     if(written.meta?.changes!==1)throw new ApiError(403,"Your Founder entitlement is no longer available.");
    }else{
    const result=await env.DB.batch([
      env.DB.prepare("INSERT INTO search_requests(id,member_id,intent_id,units,results_json) SELECT ?,?,?,?,? FROM wallets WHERE member_id=? AND kind='search' AND balance>=?").bind(key,m.id,intent,cost,resultsJson,m.id,cost),
      env.DB.prepare("UPDATE wallets SET balance=balance-? WHERE member_id=? AND kind='search' AND EXISTS (SELECT 1 FROM search_requests WHERE id=? AND member_id=?) AND balance>=?").bind(cost,m.id,key,m.id,cost),
      env.DB.prepare("INSERT INTO ledger_entries(id,wallet_id,amount,source,idempotency_key,reference_id) SELECT ?,id,?,?,?,? FROM wallets WHERE member_id=? AND kind='search' AND EXISTS (SELECT 1 FROM search_requests WHERE id=? AND member_id=?)").bind(crypto.randomUUID(),-cost,"search","search:"+key,key,m.id,key,m.id)
    ]);
    if(result[0]?.meta?.changes!==1)throw new ApiError(402,"No credits remaining.");
    }
  }catch(e){
    const old=await findReceipt();
    if(old)return await replay(old);
    if(e instanceof ApiError)throw e;
    throw new ApiError(503,"Search temporarily unavailable.");
  }
  // A block may have committed during the receipt write. Re-check current
  // availability and reciprocal permission before showing any captured row.
  const safe=(filters.blocking||network||pool==="own_agent")?await eligibleDiscovery(env.DB,{...filters,now:new Date().toISOString()},matches.map(m=>m.id)):matches;
  return reply({matches:await showPhotos(safe),creditsUsed:cost,...(network?{searchReceipt:key,searchPool:pool,outsideSurchargeMinor:pool==="cross_agent"?outsideSurchargeMinor:0}:{}),message:safe.length?"Only opted-in adults appear in matching.":cost?"Some matches are no longer available.":direct?"No compatible profiles found.":"No compatible profiles found; no credits charged."});
 }catch(e){return responseError(e)}
}
