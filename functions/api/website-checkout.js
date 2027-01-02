import {agentReleaseEnv} from "../_lib/agent-release-config.js";
import {directConnectionsEnabled} from "../_lib/founder-direct-connections.js";
import {introExchangeEnabled} from "../_lib/intro-exchange.js";
import {introductionContactsEnabled} from "../_lib/introduction-contacts.js";
import {deliverTelegramAlbum} from "../_lib/telegram-album.js";
import {ApiError,bodyJson,responseError} from "../_lib/auth.js";
import {sameOrigin} from "../_lib/telegram-web-session.js";
import {getWebsiteMember} from "../_lib/website-member.js";
import {notifyMember} from "../_lib/notifications.js";
import {createWebsitePaidFlow} from "../_lib/website-paid-flow.js";

const headers={"cache-control":"private, no-store","vary":"Cookie","referrer-policy":"no-referrer"};
const validId=value=>typeof value==="string"&&/^[A-Za-z0-9_:-]{1,80}$/.test(value);
async function notifySettlement(env,connectionId,payer){
 if(env.TELEGRAM_MEMBER_NOTIFICATIONS_ENABLED!=="true")return;
 try{
  const sends=await env.DB.prepare(`SELECT DISTINCT o.member_id AS memberId,
   CASE WHEN o.member_id=i.requester_id THEN i.recipient_id ELSE i.requester_id END AS peerId
   FROM staged_website_outbox o JOIN introduction_requests i ON i.id=o.connection_id
   JOIN staged_web_connection_spends s ON s.connection_id=i.id
   WHERE i.id=? AND ? IN(i.requester_id,i.recipient_id) AND o.kind='settled'
   AND o.member_id IN(i.requester_id,i.recipient_id) AND i.state='completed'
   AND NOT EXISTS(SELECT 1 FROM staged_web_credit_reversals r WHERE r.spend_id=s.id)`).bind(connectionId,payer).all();
  await Promise.all((sends.results||[]).map(({memberId,peerId})=>notifyMember(env,memberId,
   "You have an update on an Emorva connection. Open your requests on Emorva.",
   {fromMemberId:peerId,interactionId:connectionId})));
 }catch{/* The private website receipt remains the source of truth. */}
}
export async function onRequestPost({request,env,waitUntil}){
 try{
  if(directConnectionsEnabled(env))throw new ApiError(404,"Credit checkout has been retired. Open your connection for direct payment.");
  if(env.WEBSITE_CHECKOUT_ENABLED!=="true"||env.WEBSITE_CREDIT_RECEIPTS_ENABLED!=="true"||env.MEMBER_BLOCKING_GUARDS_REQUIRED!=="true")throw new ApiError(404,"Website checkout is unavailable.");
  if(request.headers.has("authorization"))throw new ApiError(401,"Sign in on the standalone website.");
  sameOrigin(request);
  const member=await getWebsiteMember(request,env);
  if(!member)throw new ApiError(401,"Sign in on the standalone website.");
  const {action,connectionId,quoteId,confirmed}=await bodyJson(request,600);
  if(!validId(connectionId))throw new ApiError(400,"Choose a connection.");
  if(introExchangeEnabled(env)&&["quote","settle"].includes(action)){
   const marked=await env.DB.prepare("SELECT i.requester_id,i.recipient_id FROM introduction_requests i "+
    "JOIN staged_intro_exchanges x ON x.connection_id=i.id WHERE i.id=? AND ? IN(i.requester_id,i.recipient_id) AND i.state='pending_payment'").bind(connectionId,member.id).first();
   if(marked){
    if(!introductionContactsEnabled(env))throw new ApiError(409,"Private contact exchange is not available yet.");
    const count=await env.DB.prepare("SELECT count(*) AS n FROM staged_intro_contact_bundles WHERE connection_id=? AND member_id IN (?,?)")
     .bind(connectionId,marked.requester_id,marked.recipient_id).first();
    if(Number(count?.n)!==2)throw new ApiError(409,"Both people must save the contact details they want to share before payment.");
   }
  }
  if((env.EMORVA_BW_INTRO_CHECKOUT==="enabled"||env.EMORVA_BW_INTRO_READS==="enabled")&&["quote","settle"].includes(action)){
   const reserved=await env.DB.prepare("SELECT 1 AS yes FROM staged_intro_build_wave_orders WHERE connection_id=? AND payer_id=?").bind(connectionId,member.id).first();
   if(reserved)throw new ApiError(409,"Check the existing Build Wave payment before trying again.");
  }
  if(env.EMORVA_PAYSTACK_INTRO_SCHEMA==="ready"&&["quote","settle"].includes(action)){
   const reserved=await env.DB.prepare("SELECT 1 AS yes FROM staged_intro_paystack_orders WHERE connection_id=?").bind(connectionId).first();
   if(reserved||agentReleaseEnv(env,"EMORVA_PAYSTACK_INTRO_MANUAL_SCHEMA")==="ready"&&await env.DB.prepare("SELECT 1 FROM staged_intro_manual_orders WHERE connection_id=?").bind(connectionId).first())throw new ApiError(409,"Check the existing Paystack payment before trying again.");
  }
  const principal={channel:"website",memberId:member.id};
  const flow=createWebsitePaidFlow(env);
  if(action==="quote")return Response.json(await flow.quote(principal,connectionId),{headers});
  if(action==="settle"){
   if(confirmed!==true||!validId(quoteId))throw new ApiError(400,"Confirm the quoted fee before spending credits.");
   const result=await flow.settle(principal,{connectionId,quoteId});
   if(result.state==="completed"){
    // Replays may resume pending work. Each snapshot can be claimed only once.
    const delivery=Promise.allSettled([
     ...(result.replayed?[]:[notifySettlement(env,connectionId,member.id)]),
     ...["preview","mutual"].map(scope=>deliverTelegramAlbum(env,{connectionId,scope}))
    ]);
    if(waitUntil)waitUntil(delivery);else await delivery;
   }
   return Response.json(result,{headers});
  }
  throw new ApiError(400,"Choose a checkout action.");
 }catch(error){
  const response=responseError(error);
  for(const [name,value] of Object.entries(headers))response.headers.set(name,value);
  return response;
 }
}
