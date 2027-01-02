import {agentReleaseEnv} from "../_lib/agent-release-config.js";
import {agentNetworkEnabled,requireAgentNetwork,requestScopeSql} from "../_lib/agent-network.js";
import {directConnectionsEnabled,directFounderReady,isDirectConnectionFounder} from "../_lib/founder-direct-connections.js";
import {interactionOpenSql,memberBlockingGuardEnabled,unblockedPairSql} from "../_lib/member-blocking.js";
import {memberSession,requireAssured} from "../_lib/member.js";
import {bodyJson,ApiError,responseError} from "../_lib/auth.js";
import {getIntent} from "../_lib/catalog.js";
import {matchingAvailability} from "../_lib/free-availability.js";
import {introTelegramRequired,introTelegramSql,requireIntroTelegram} from "../_lib/intro-telegram.js";
import {introExchangeEnabled,markedIntro} from "../_lib/intro-exchange.js";
import {deliverTelegramAlbum,queueTelegramAlbum} from "../_lib/telegram-album.js";
import {notifyMember} from "../_lib/notifications.js";
import {linkedRequests,isStandalone,isWebsiteCandidate,requireWebsiteConnectionGuards,requireWebsiteOrigin,websiteConnectionsTracked,websiteRow} from "../_lib/website-connections.js";
const recipientIdPattern=/^(?:email:)?[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const twoPayerEnabled=env=>!directConnectionsEnabled(env)&&env.WEBSITE_TWO_PAYER_CHECKOUT_ENABLED==="true";
const reply=x=>Response.json(x,{headers:{"cache-control":"no-store"}});

export async function onRequestGet({request,env}){
 try{
  if(isStandalone(request))requireWebsiteOrigin(request);
  const m=await memberSession(request,env);
  requireAssured(m);
  const blocking=memberBlockingGuardEnabled(env),tracked=websiteConnectionsTracked(env);
  if(tracked)requireWebsiteConnectionGuards(env);
  const checkout=tracked?websiteRow("i"):"0";
  const channel=tracked&&!isStandalone(request)&&!linkedRequests(request,env,m)?" AND NOT "+checkout:"";
  const gate=interactionOpenSql(blocking,"i.id")+" AND "+unblockedPairSql(blocking,"i.requester_id","i.recipient_id");
  const direct=directConnectionsEnabled(env);
  const joint=tracked&&(direct||twoPayerEnabled(env))?"EXISTS (SELECT 1 FROM staged_website_joint_checkout j WHERE j.connection_id=i.id)":"0";
  const exchange=tracked&&introExchangeEnabled(env)?markedIntro("i"):"0";
  const bw=tracked&&introExchangeEnabled(env)&&(env.EMORVA_BW_INTRO_CHECKOUT==="enabled"||env.EMORVA_BW_INTRO_READS==="enabled");
  const reservation=bw||(direct&&directFounderReady(env))?"EXISTS(SELECT 1 FROM staged_intro_build_wave_orders o WHERE o.connection_id=i.id)":"0";
  const paystackReads=tracked&&env.EMORVA_PAYSTACK_INTRO_SCHEMA==="ready";
  const directReservation=paystackReads?"(EXISTS(SELECT 1 FROM staged_intro_paystack_orders o WHERE o.connection_id=i.id)"+(agentReleaseEnv(env,"EMORVA_PAYSTACK_INTRO_MANUAL_SCHEMA")==="ready"?" OR EXISTS(SELECT 1 FROM staged_intro_manual_orders o WHERE o.connection_id=i.id)":"")+")":"0";
  const eligibleFounder=direct&&directFounderReady(env)?await isDirectConnectionFounder(env,m.id):false;
  const v=await env.DB.prepare("SELECT id,intent_id,state,created_at,expires_at,CASE WHEN requester_id=? THEN 'sent' ELSE 'received' END direction,"+checkout+" website_checkout,"+joint+" joint_checkout,"+exchange+" intro_exchange,"+reservation+" build_wave_reserved,"+directReservation+" paystack_reserved FROM introduction_requests i WHERE (requester_id=? OR recipient_id=?) AND "+gate+channel+" ORDER BY created_at DESC LIMIT 50").bind(m.id,m.id,m.id).all();
  return reply({checkoutAvailable:!direct&&isStandalone(request)&&env.WEBSITE_CHECKOUT_ENABLED==="true"&&env.WEBSITE_CREDIT_RECEIPTS_ENABLED==="true"&&env.MEMBER_BLOCKING_GUARDS_REQUIRED==="true",requests:(v.results||[]).map(({website_checkout,joint_checkout,intro_exchange,build_wave_reserved,paystack_reserved,...row})=>{
   const reserved=build_wave_reserved===1||paystack_reserved===1;
   const free=eligibleFounder&&row.direction==="sent"&&!reserved&&intro_exchange===1&&joint_checkout!==1;
   return {...row,...(intro_exchange===1?{introExchange:true}:{}),
    ...((bw||direct||paystack_reserved===1)&&intro_exchange===1&&joint_checkout!==1&&!free?{buildWaveCheckout:true,buildWaveReserved:reserved,directCheckout:paystack_reserved===1||direct&&build_wave_reserved!==1}:{}),
    ...(free?{founderFreeConnection:true}:{}),websiteCheckout:website_checkout===1,...(website_checkout===1?{checkoutMode:joint_checkout===1?"two_payer":"requester_only"}:{})};
  })});
 }catch(error){return responseError(error);}
}

export async function onRequestPost({request,env,waitUntil}){
 try{
  if(isStandalone(request))requireWebsiteOrigin(request);
  const m=await memberSession(request,env);
  requireAssured(m);
  requireIntroTelegram(env,m);
  const data=await bodyJson(request),target=data.recipientId,intent=String(data.intent||"");
  if(typeof target!=="string"||!recipientIdPattern.test(target)||!getIntent(intent)||target===m.id)throw new ApiError(400,"Invalid introduction request.");
  const blocking=memberBlockingGuardEnabled(env),tracked=websiteConnectionsTracked(env);
  const website=isWebsiteCandidate(request,env)||linkedRequests(request,env,m);
  if(tracked)requireWebsiteConnectionGuards(env);
  const early=website&&introExchangeEnabled(env);
  const network=agentNetworkEnabled(env);requireAgentNetwork(env);
  const scope=data.searchPool,receipt=data.searchReceipt;
  if(network&&(!early||!["own_agent","cross_agent"].includes(scope)||typeof receipt!=="string"||!/^[a-zA-Z0-9-]{16,80}$/.test(receipt)||(scope==="cross_agent"&&data.confirmCrossNetwork!==true)))
    throw new ApiError(409,"Choose a person from a current search in your selected agent network.");
  if(directConnectionsEnabled(env)&&!early)throw new ApiError(503,"Open the website to use secure mutual introductions.");
  if(early&&data.confirmIntroduction!==true)throw new ApiError(400,"Confirm what you want to share in this introduction.");
  const telegramRequired=introTelegramRequired(env);
  const sameChannel=alias=>tracked?" AND "+(website?"":"NOT ")+websiteRow(alias):"";
  const matching=(at)=>{
   const availability=matchingAvailability(env.FREE_AVAILABILITY_ENABLED==="true",intent,at);
   return {
    sql:"SELECT m.id FROM members m JOIN member_profiles p ON p.member_id=m.id JOIN member_intents i ON i.member_id=m.id AND i.intent_id=? AND i.enabled=1 WHERE m.id=? AND m.status='active' AND m.adult_assurance_status='passed' AND p.visibility='discovery' AND p.permits_invites=1 AND "+availability.sql+(telegramRequired?" AND "+introTelegramSql("m"):"")+(blocking?" AND "+unblockedPairSql(true,"?","m.id"):"")+(network?" AND "+requestScopeSql():""),
    args:[intent,target,...availability.args,...(blocking?[m.id]:[]),...(network?[receipt,m.id,intent,scope,scope,scope]:[])]
   };
  };
  const open="state IN ('requested','recipient_accepted','both_accepted','pending_payment') AND julianday(expires_at)>julianday('now')";
  const previous=()=>env.DB.prepare("SELECT i.id,i.state"+(network?",EXISTS(SELECT 1 FROM staged_agent_network_scope_valid n WHERE n.connection_id=i.id) AS scoped":"")+" FROM introduction_requests i WHERE requester_id=? AND recipient_id=? AND intent_id=? AND "+open+" AND "+interactionOpenSql(blocking,"i.id")+" AND "+unblockedPairSql(blocking,"i.requester_id","i.recipient_id")+sameChannel("i")+" LIMIT 1").bind(m.id,target,intent).first();
  const now=new Date();
  const possible=matching(now.toISOString());
  const candidate=await env.DB.prepare(possible.sql).bind(...possible.args).first();
  if(!candidate)throw new ApiError(404,"Recipient is not accepting invitations.");
  const prev=await previous();
  if(prev){if(network&&!prev.scoped)throw new ApiError(409,"Cancel the earlier unscoped request before sending a new one.");const {scoped,...prior}=prev;return reply({ok:true,...prior,replayed:true,websiteCheckout:website});}
  const id=crypto.randomUUID(),expiry=new Date(now.getTime()+24*3600*1000).toISOString();
  const current=matching(new Date().toISOString());
  const insert=env.DB.prepare(
   "INSERT INTO introduction_requests(id,requester_id,recipient_id,intent_id,state,requester_approved_at,expires_at)"+
   " SELECT ?,?,candidate.id,?,'requested',datetime('now'),? FROM ("+current.sql+") candidate"+
   " WHERE EXISTS (SELECT 1 FROM members WHERE id=? AND status='active' AND adult_assurance_status='passed'"+(telegramRequired?" AND "+introTelegramSql("members"):"")+")"+
   " AND NOT EXISTS (SELECT 1 FROM introduction_requests existing WHERE requester_id=? AND recipient_id=candidate.id"+
   " AND intent_id=? AND "+open+" AND "+interactionOpenSql(blocking,"existing.id")+sameChannel("existing")+")"
  ).bind(id,m.id,intent,expiry,...current.args,m.id,m.id,intent);
  let result;
  if(website){
   const batch=[insert,env.DB.prepare("INSERT INTO staged_website_connections(id) SELECT id FROM introduction_requests WHERE id=?").bind(id)];
   if(network)batch.push(env.DB.prepare("INSERT INTO staged_agent_network_scopes(connection_id,search_receipt,requester_agent,recipient_agent,pool) SELECT i.id,?,a.agent_id,b.agent_id,? FROM introduction_requests i JOIN staged_agent_network_assignments a ON a.member_id=i.requester_id JOIN staged_agent_network_assignments b ON b.member_id=i.recipient_id WHERE i.id=?").bind(receipt,scope,id));
   if(twoPayerEnabled(env))batch.push(env.DB.prepare("INSERT INTO staged_website_joint_checkout(connection_id) SELECT id FROM staged_website_connections WHERE id=?").bind(id));
   if(early)batch.push(env.DB.prepare("INSERT INTO staged_intro_exchanges(connection_id) SELECT id FROM staged_website_connections WHERE id=?").bind(id));
   const album=!early||data.shareIntroMedia===true?queueTelegramAlbum(env,{connectionId:id,scope:"preview",early}):null;
   if(album)batch.push(album);
   [result]=await env.DB.batch(batch);
  }else{
   result=await insert.run();
  }
  if(result.meta?.changes!==1){
   const replay=await previous();
   if(replay){if(network&&!replay.scoped)throw new ApiError(409,"Cancel the earlier unscoped request before sending a new one.");const {scoped,...prior}=replay;return reply({ok:true,...prior,replayed:true,websiteCheckout:website});}
   throw new ApiError(404,"Recipient is not accepting invitations.");
  }

  if(early&&data.shareIntroMedia===true){
   const send=deliverTelegramAlbum(env,{connectionId:id,scope:"preview",early:true}).catch(()=>{});
   if(waitUntil)waitUntil(send);else await send;
  }
  await notifyMember(env,target,website?"You have a new connection request. Open Requests in Emorva.":"You have a new Emorva connection request. Open the Mini App to accept or decline.",{fromMemberId:m.id,interactionId:id});
  return reply({ok:true,id,state:"requested",websiteCheckout:website,message:"Interest request saved. No money charged and no private contacts shared."});
 }catch(error){return responseError(error);}
}
