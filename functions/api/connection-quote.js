import {directConnectionsEnabled} from "../_lib/founder-direct-connections.js";
import {websiteConnectionsTracked,websiteRow} from "../_lib/website-connections.js";
import {interactionOpenSql,memberBlockingGuardEnabled,unblockedPairSql} from "../_lib/member-blocking.js";
import {authenticate,ApiError,responseError} from "../_lib/auth.js";
import {getIntent} from "../_lib/catalog.js";

const channels={
 telegram:{kind:"connection_telegram",currency:"XTR"},
 web:{kind:"connection_web",currency:"WEB_CREDIT"}
};
const idPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export function describeBalance(balance,required){
 if(!Number.isSafeInteger(balance)||balance<0||!Number.isSafeInteger(required)||required<=0)return {state:"pricing_unavailable",shortfall:null};
 return {state:balance<required?"top_up_required":"balance_sufficient",shortfall:Math.max(0,required-balance)};
}

export async function onRequestGet({request,env}){
 try{
  if(directConnectionsEnabled(env))throw new ApiError(404,"Credit checkout has been retired. Open your connection on Emorva.");
  const user=await authenticate(request,env);
  if(!env.DB)throw new ApiError(503,"Member database unavailable.");
  const params=new URL(request.url).searchParams;
  const id=params.get("id")||"",channel=params.get("channel")||"";
  if(!idPattern.test(id)||!Object.hasOwn(channels,channel))throw new ApiError(400,"Choose a valid connection and payment channel.");
  const rail=channels[channel];
  const blocking=memberBlockingGuardEnabled(env);
  const gate=interactionOpenSql(blocking,"r.id")+" AND "+unblockedPairSql(blocking,"a.id","b.id")+(websiteConnectionsTracked(env)?" AND NOT "+websiteRow("r"):"");
  const row=await env.DB.prepare(
    "SELECT r.intent_id, COALESCE(w.balance-w.reserved,0) AS balance FROM introduction_requests r JOIN members a ON a.id=r.requester_id JOIN members b ON b.id=r.recipient_id LEFT JOIN wallets w ON w.member_id=a.id AND w.kind=? AND w.currency=? WHERE r.id=? AND a.telegram_user_id=? AND r.state='both_accepted' AND r.requester_approved_at IS NOT NULL AND r.recipient_approved_at IS NOT NULL AND julianday(r.expires_at)>julianday('now') AND a.status='active' AND b.status='active' AND a.adult_assurance_status='passed' AND b.adult_assurance_status='passed' AND "+gate
  ).bind(rail.kind,rail.currency,id,user.telegramId).first();
  const item=row&&getIntent(row.intent_id);
  if(!item)throw new ApiError(404,"There is no connection ready to review.");
  // Do not infer a credit or Stars exchange rate from a guide price in naira.
  // A reviewed provider and explicit per-channel pricing are prerequisites to checkout.
  const required=null;
  const result=describeBalance(row.balance,required);
  return Response.json({id,label:item.label,guidePriceNgn:item.ngn,currency:rail.currency,availableBalance:row.balance,required,shortfall:result.shortfall,state:result.state,paymentEnabled:false},{headers:{"cache-control":"no-store"}});
 }catch(e){return responseError(e);}
}
