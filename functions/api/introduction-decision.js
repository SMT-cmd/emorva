import {interactionOpenSql,memberBlockingGuardEnabled,unblockedPairSql} from "../_lib/member-blocking.js";
import {memberSession,requireAssured} from "../_lib/member.js";
import {bodyJson,ApiError,responseError} from "../_lib/auth.js";
import {queueTelegramAlbum,deliverTelegramAlbum} from "../_lib/telegram-album.js";
import {notifyMember} from "../_lib/notifications.js";
import {isStandalone,requireWebsiteConnectionGuards,requireWebsiteOrigin,websiteConnectionsTracked,websiteRow} from "../_lib/website-connections.js";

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
  const {id,decision}=await bodyJson(request);
  if(typeof id!=="string"||!idPattern.test(id)||typeof decision!=="string"||!Object.hasOwn(decisionSql,decision))
    throw new ApiError(400,"Choose a valid action for an introduction.");
  const blocking=memberBlockingGuardEnabled(env),tracked=websiteConnectionsTracked(env);
  if(tracked)requireWebsiteConnectionGuards(env);
  const gate=interactionOpenSql(blocking,"introduction_requests.id")+" AND "+unblockedPairSql(blocking,"introduction_requests.requester_id","introduction_requests.recipient_id");
  const marker=tracked?websiteRow("introduction_requests"):"0";
  const row=await env.DB.prepare("SELECT requester_id,recipient_id,state,"+marker+" AS website_checkout FROM introduction_requests WHERE id=? AND (requester_id=? OR recipient_id=?) AND "+gate)
   .bind(id,member.id,member.id).first();
  const unavailable=()=>new ApiError(409,"This request has expired, changed or is not available to this account.");
  if(!row||row.website_checkout===1&&!isStandalone(request))throw unavailable();
  const site=row.website_checkout===1;
  const belongs=decision==="cancel"?row.requester_id===member.id:row.recipient_id===member.id;
  if(!belongs)throw unavailable();
  const next=decision==="accept"?(site?"pending_payment":"both_accepted"):decision==="decline"?"declined":"cancelled";
  if(row.state!==next){
   const onlyChannel=tracked?" AND "+(site?"":"NOT ")+marker:"";
   const update=env.DB.prepare((site?websiteDecisionSql:decisionSql)[decision]+" AND "+gate+onlyChannel).bind(id,member.id);
   const album=site&&decision==="accept"?queueTelegramAlbum(env,{connectionId:id,scope:"mutual"}):null;
   const result=album?(await env.DB.batch([update,album]))[0]:await update.run();
   if(result.meta?.changes!==1)throw unavailable();
   const peer=row.requester_id===member.id?row.recipient_id:row.requester_id;
   const notice=site?"You have an update on an Emorva request. Sign in on the website to view it: "+new URL("/app?view=requests",request.url).href:"You have an update on an Emorva request. Open the Mini App.";
   await notifyMember(env,peer,notice,{fromMemberId:member.id,interactionId:id});
  }
  if(site&&decision==="accept"&&env.TELEGRAM_PROFILE_ALBUM_ENABLED==="true"){
   const delivery=Promise.resolve().then(()=>deliverTelegramAlbum(env,{connectionId:id,scope:"mutual"})).catch(()=>{});
   if(waitUntil)waitUntil(delivery);else await delivery;
  }
  return Response.json({ok:true,state:next,...(site?{websiteCheckout:true}:{}),paymentEnabled:false,contactShared:false},{headers:{"cache-control":"no-store"}});
 }catch(error){return responseError(error);}
}
