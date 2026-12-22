import {interactionOpenSql,memberBlockingGuardEnabled,unblockedPairSql} from "../_lib/member-blocking.js";
import {memberSession,requireAssured} from "../_lib/member.js";
import {bodyJson,ApiError,responseError} from "../_lib/auth.js";
import {introTelegramSql,requireIntroTelegram} from "../_lib/intro-telegram.js";
import {introExchangeEnabled,markedIntro} from "../_lib/intro-exchange.js";
import {deliverTelegramAlbum,queueTelegramAlbum} from "../_lib/telegram-album.js";
import {notifyMember} from "../_lib/notifications.js";
import {linkedRequests,isStandalone,requireWebsiteConnectionGuards,requireWebsiteOrigin,websiteConnectionsTracked,websiteRow} from "../_lib/website-connections.js";

const idPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const expires=" AND julianday(expires_at)>julianday('now')";
const adults=" AND EXISTS (SELECT 1 FROM members m WHERE m.id=requester_id AND m.status='active' AND m.adult_assurance_status='passed') AND EXISTS (SELECT 1 FROM members m WHERE m.id=recipient_id AND m.status='active' AND m.adult_assurance_status='passed')";
function queries(accepted){
 return {
  withdraw:"UPDATE introduction_requests SET state='cancelled' WHERE id=? AND recipient_id=? AND state='"+accepted+"'"+expires,
  accept:"UPDATE introduction_requests SET state='"+accepted+"',recipient_approved_at=datetime('now') WHERE id=? AND recipient_id=? AND state='requested' AND requester_approved_at IS NOT NULL"+expires+adults,
  decline:"UPDATE introduction_requests SET state='declined' WHERE id=? AND recipient_id=? AND state='requested'"+expires,
  cancel:"UPDATE introduction_requests SET state='cancelled' WHERE id=? AND requester_id=? AND state IN ('requested','"+accepted+"')"+expires
 };
}
export const decisionSql=queries("both_accepted");
const websiteDecisionSql=queries("pending_payment");

export async function onRequestPost({request,env,waitUntil}){
 try{
  if(isStandalone(request))requireWebsiteOrigin(request);
  const member=await memberSession(request,env);
  requireAssured(member);
  const {id,decision,confirmIntroduction,shareIntroMedia}=await bodyJson(request);
  if(typeof id!=="string"||!idPattern.test(id)||typeof decision!=="string"||!Object.hasOwn(decisionSql,decision))
    throw new ApiError(400,"Choose a valid action for an introduction.");
  const blocking=memberBlockingGuardEnabled(env),tracked=websiteConnectionsTracked(env);
  if(tracked)requireWebsiteConnectionGuards(env);
  const gate=interactionOpenSql(blocking,"introduction_requests.id")+" AND "+unblockedPairSql(blocking,"introduction_requests.requester_id","introduction_requests.recipient_id");
  const marker=tracked?websiteRow("introduction_requests"):"0";
  const earlyMarker=tracked&&introExchangeEnabled(env)?markedIntro("introduction_requests"):"0";
  const row=await env.DB.prepare("SELECT requester_id,recipient_id,state,"+marker+" AS website_checkout,"+earlyMarker+" AS intro_exchange FROM introduction_requests WHERE id=? AND (requester_id=? OR recipient_id=?) AND "+gate)
   .bind(id,member.id,member.id).first();
  const unavailable=()=>new ApiError(409,"This request has expired, changed or is not available to this account.");
  if(!row||row.website_checkout===1&&!isStandalone(request)&&!linkedRequests(request,env,member))throw unavailable();
  const site=row.website_checkout===1;
  const early=row.intro_exchange===1;
  if(early&&decision==="accept")requireIntroTelegram(env,member);
  if(early&&decision==="accept"&&confirmIntroduction!==true)throw new ApiError(400,"Confirm what you want to share in this introduction.");
  const belongs=decision==="cancel"?row.requester_id===member.id:row.recipient_id===member.id;
  if(!belongs)throw unavailable();
  const next=decision==="accept"?(site&&!early?"pending_payment":"both_accepted"):decision==="decline"?"declined":"cancelled";
  if(row.state!==next){
   const onlyChannel=tracked?" AND "+(site?"":"NOT ")+marker:"";
   const actions=site&&!early?websiteDecisionSql:decisionSql;
   const decisionStatement=early&&["withdraw","cancel"].includes(decision)?actions[decision].replace(/state='both_accepted'/,"state IN ('both_accepted','pending_payment')").replace("IN ('requested','both_accepted')","IN ('requested','both_accepted','pending_payment')"):actions[decision];
   const update=env.DB.prepare(decisionStatement+" AND "+gate+onlyChannel+(early&&decision==="accept"?" AND EXISTS (SELECT 1 FROM members a JOIN members b ON b.id=recipient_id WHERE a.id=requester_id AND "+introTelegramSql("a")+" AND "+introTelegramSql("b")+")":"")).bind(id,member.id);
   const album=site&&decision==="accept"&&(!early||shareIntroMedia===true)?queueTelegramAlbum(env,{connectionId:id,scope:"mutual",early}):null;
   const result=album?(await env.DB.batch([update,album]))[0]:await update.run();
   if(result.meta?.changes!==1)throw unavailable();
   if(album&&early){
    const send=deliverTelegramAlbum(env,{connectionId:id,scope:"mutual",early:true}).catch(()=>{});
    if(waitUntil)waitUntil(send);else await send;
   }
   const peer=row.requester_id===member.id?row.recipient_id:row.requester_id;
   const notice=site?"Your connection request has an update. Open Requests in Emorva.":"You have an update on an Emorva request. Open the Mini App.";
   await notifyMember(env,peer,notice,{fromMemberId:member.id,interactionId:id});
  }
  return Response.json({ok:true,state:next,...(site?{websiteCheckout:true}:{}),paymentEnabled:false,contactShared:false},{headers:{"cache-control":"no-store"}});
 }catch(error){return responseError(error);}
}
