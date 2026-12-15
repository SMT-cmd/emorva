import {changeWebFreeAvailability,matchingAvailability} from "./free-availability.js";
import {memberBlockingGuardEnabled} from "./member-blocking.js";
import {getIntent} from "./catalog.js";
import {seal,unseal,checkPhone} from "./private.js";
import {ApiError} from "./auth.js";
import {createWebsiteJointCheckout,jointCheckoutEnabled} from "./website-joint-checkout.js";
import {founderCreditState,founderReceipt} from "./founder-credits.js";
import {chargeReceiptSql,chargeReceiptView,websiteBalanceSql} from "./web-credit-recovery.js";
import {currentAgentPaymentScope,requireAgentCreditScope,sameAgentPaymentSql,secureOnlyCrossAgentEnabled} from "./connection-payment-scope.js";

const active = a=>a+".status='active' AND "+a+".adult_assurance_status='passed'";
const validText=(v,n)=>typeof v==="string"&&v.trim().length>0&&v.length<=n;
const now=()=>new Date().toISOString();
const hour=()=>new Date(Date.now()+24*3600000).toISOString();
const uuid=()=>crypto.randomUUID();
const fail=(status,message)=>{throw new ApiError(status,message);};
const n=r=>Number(r?.meta?.changes||0);
export function createWebsitePaidFlow(env) {
 const {DB:db}=env;
 const joint=createWebsiteJointCheckout(env);
 const sql=(q,...p)=>db.prepare(q).bind(...p);
 const row=(q,...p)=>sql(q,...p).first();
 const all=async(q,...p)=>(await sql(q,...p).all()).results;
 const run=(q,...p)=>sql(q,...p).run();
 async function who(actor){
  // Only the standalone website's server-side session middleware may set this principal.
  if(actor?.channel!=="website"||!validText(actor.memberId,80))fail(401,"Sign in on the standalone website.");
  const m=await row("SELECT id FROM members WHERE id=? AND "+active("members"),actor.memberId);
  if(!m)fail(403,"An active, age-verified account is required.");
  return m.id;
 }
 function eligibility(intent){
  const availability=env.FREE_AVAILABILITY_ENABLED==="true"
   ?matchingAvailability(true,intent,now())
   :{sql:"EXISTS (SELECT 1 FROM availability_sessions a WHERE a.member_id=p.member_id AND a.intent_id=x.intent_id AND a.state='reserved' AND julianday(a.expires_at)>julianday('now'))",args:[]};
  return {sql:" AND "+active("m")+" AND p.visibility='discovery' AND p.permits_invites=1 AND "+availability.sql,args:availability.args};
 }
 const blocksEnabled=memberBlockingGuardEnabled(env);
 // Arguments are internal SQL column names or placeholder tokens, never user input.
 const pairAllowed=(a,b)=>blocksEnabled?" AND NOT EXISTS (SELECT 1 FROM member_block_pairs blocked WHERE blocked.member_a="+a+" AND blocked.member_b="+b+")":"";
 const relationAllowed=i=>blocksEnabled?pairAllowed(i+".requester_id",i+".recipient_id")+" AND NOT EXISTS (SELECT 1 FROM member_block_closed_interactions c WHERE c.introduction_id="+i+".id)":"";
 const peerAllowed=memberCol=>pairAllowed("?",memberCol);
 const peerArgs=memberId=>blocksEnabled?[memberId]:[];
 const participants=async(id,m)=>row("SELECT i.*,j.connection_id IS NOT NULL AS jointCheckout,j.finder_units AS jointPrice FROM introduction_requests i JOIN staged_website_connections w ON w.id=i.id LEFT JOIN staged_website_joint_checkout j ON j.connection_id=i.id WHERE i.id=? AND (i.requester_id=? OR i.recipient_id=?)",id,m,m);
 const previewJoin=" LEFT JOIN staged_website_preview_choice c ON c.member_id=m.id LEFT JOIN profile_media f ON f.id=c.media_id AND f.member_id=m.id AND f.moderation_status='approved' AND f.audience='discovery' AND f.storage_key IS NOT NULL";
 return {
  async optInNotifications(actor,on){
   const m=await who(actor);
   if(on===true){
    const linked=await row("SELECT telegram_user_id FROM members WHERE id=?",m);
    if(!linked?.telegram_user_id)fail(409,"Link Telegram before enabling updates.");
    await run("INSERT OR IGNORE INTO staged_website_notification_optins(member_id) VALUES(?)",m);
   }else if(on===false){
    await db.batch([sql("DELETE FROM staged_website_notification_optins WHERE member_id=?",m),sql("DELETE FROM staged_website_outbox WHERE member_id=?",m)]);
   }else fail(400,"Choose whether to receive updates.");
  },
  async choosePreview(actor,mediaId){
   const m=await who(actor);
   if(mediaId===null){
    await db.batch([sql("DELETE FROM staged_website_preview_choice WHERE member_id=?",m),sql("UPDATE profile_media SET audience='hidden' WHERE member_id=?",m)]);
    return;
   }
   if(!validText(mediaId,80))fail(400,"Choose a profile preview.");
   const r=await row("SELECT id FROM profile_media WHERE id=? AND member_id=? AND moderation_status='approved' AND storage_key IS NOT NULL",mediaId,m);
   if(!r)fail(409,"This file is not ready for discovery.");
   await db.batch([
    sql("UPDATE profile_media SET audience='hidden' WHERE member_id=?",m),
    sql("UPDATE profile_media SET audience='discovery' WHERE id=? AND member_id=? AND moderation_status='approved'",mediaId,m),
    sql("INSERT INTO staged_website_preview_choice(member_id,media_id) VALUES (?,?) ON CONFLICT(member_id) DO UPDATE SET media_id=excluded.media_id,opted_in_at=datetime('now')",m,mediaId)
   ]);
  },
  async availability(actor,intent,on){
   const m=await who(actor);
   if(!getIntent(intent)||typeof on!=="boolean")fail(400,"Choose an intention and availability.");
   if(!on&&env.FREE_AVAILABILITY_ENABLED==="true")return changeWebFreeAvailability(db,m,"pause");
   if(!on){await run("UPDATE availability_sessions SET state='cancelled',settled_at=datetime('now') WHERE member_id=? AND intent_id=? AND state='reserved'",m,intent);return}
   const profile=await row("SELECT 1 AS ok FROM member_profiles p JOIN member_intents i ON i.member_id=p.member_id WHERE p.member_id=? AND p.visibility='discovery' AND p.permits_invites=1 AND i.intent_id=? AND i.enabled=1",m,intent);
   if(!profile)fail(409,"Publish your profile and enable that category first.");
   if(env.FREE_AVAILABILITY_ENABLED==="true"){
    const result=await changeWebFreeAvailability(db,m,"start");
    if(!result.available)fail(409,"Availability could not be enabled.");
    return result;
   }
   await db.batch([
    sql("UPDATE availability_sessions SET state='cancelled',settled_at=datetime('now') WHERE member_id=? AND intent_id=? AND state='reserved'",m,intent),
    sql("INSERT INTO availability_sessions(id,member_id,intent_id,started_at,expires_at,state,reserve_credits) VALUES(?,?,?,?,?,'reserved',0)",uuid(),m,intent,now(),hour())
   ]);
  },
  async discover(actor,{state,intent}){
   const m=await who(actor);
   if(!validText(state,70)||!getIntent(intent))fail(400,"Choose a state and an intention.");
   const region=state.trim().replace(/\s+state$/i,"");
   if(region.length<2)fail(400,"Choose a state.");
   const eligible=eligibility(intent);
   return all("SELECT m.id,p.public_name AS name,p.age_years AS age,p.state_region AS region,f.id AS previewId,f.media_type AS mediaType FROM members m JOIN member_profiles p ON p.member_id=m.id JOIN member_intents x ON x.member_id=m.id AND x.enabled=1"+previewJoin+" WHERE m.id<>? AND x.intent_id=? AND LOWER(TRIM(p.state_region)) IN (LOWER(?),LOWER(?))"+eligible.sql+peerAllowed("m.id")+" ORDER BY p.updated_at DESC,m.id LIMIT 12",m,intent,region,region+" State",...eligible.args,...peerArgs(m));
  },
  async previewLocator(actor,{mediaId,intent}){
   const m=await who(actor);
   if(!validText(mediaId,80)||!getIntent(intent))fail(400,"Invalid preview.");
   // Resolve to a private storage object only in the server; never serialize its key to the browser.
   const eligible=eligibility(intent);
   const file=await row("SELECT f.storage_key AS key,f.mime_type AS mime FROM members m JOIN member_profiles p ON p.member_id=m.id JOIN member_intents x ON x.member_id=m.id AND x.enabled=1"+previewJoin+" WHERE f.id=? AND m.id<>? AND x.intent_id=?"+eligible.sql+peerAllowed("m.id"),mediaId,m,intent,...eligible.args,...peerArgs(m));
   if(!file)fail(404,"This preview is no longer available.");
   return file;
  },
  async inbox(actor){
   const m=await who(actor);
   return all("SELECT i.id,i.state,i.intent_id AS intent,i.expires_at AS expiresAt,CASE WHEN EXISTS(SELECT 1 FROM staged_website_joint_checkout j WHERE j.connection_id=i.id) THEN 'two_payer' ELSE 'requester_only' END AS checkoutMode,CASE WHEN i.requester_id=? THEN 'sent' ELSE 'received' END AS direction,p.public_name AS name,p.state_region AS region FROM staged_website_connections w JOIN introduction_requests i ON i.id=w.id JOIN members m ON m.id=CASE WHEN requester_id=? THEN recipient_id ELSE requester_id END LEFT JOIN member_profiles p ON p.member_id=m.id WHERE (i.requester_id=? OR i.recipient_id=?) AND "+active("m")+relationAllowed("i")+" ORDER BY i.created_at DESC,i.id LIMIT 50",m,m,m,m);
  },
  async request(actor,{recipientId,intent}){
   const m=await who(actor);
   if(!validText(recipientId,80)||recipientId===m||!getIntent(intent))fail(400,"Choose a valid connection.");
   const findPrevious=()=>row("SELECT i.id,i.state FROM introduction_requests i JOIN staged_website_connections w ON w.id=i.id WHERE i.requester_id=? AND i.recipient_id=? AND i.intent_id=? AND i.state IN ('requested','pending_payment') AND julianday(i.expires_at)>julianday('now')"+relationAllowed("i"),m,recipientId,intent);
   const previous=await findPrevious();
   if(previous)return previous;
   const id=uuid(), expiry=hour(), eligible=eligibility(intent);
   const q="INSERT INTO introduction_requests(id,requester_id,recipient_id,intent_id,state,requester_approved_at,expires_at) SELECT ?,?,m.id,?,'requested',datetime('now'),? FROM members m JOIN member_profiles p ON p.member_id=m.id JOIN member_intents x ON x.member_id=m.id AND x.enabled=1 WHERE m.id=? AND x.intent_id=?"+eligible.sql+peerAllowed("m.id")+" AND NOT EXISTS(SELECT 1 FROM introduction_requests i JOIN staged_website_connections w ON w.id=i.id WHERE i.requester_id=? AND i.recipient_id=m.id AND i.intent_id=x.intent_id AND i.state IN ('requested','pending_payment') AND julianday(i.expires_at)>julianday('now')"+relationAllowed("i")+")";
   const result=await db.batch([
    sql(q,id,m,intent,expiry,recipientId,intent,...eligible.args,...peerArgs(m),m),
    sql("INSERT INTO staged_website_connections(id) SELECT id FROM introduction_requests WHERE id=?",id),
    ...(jointCheckoutEnabled(env)&&!secureOnlyCrossAgentEnabled(env)?[sql("INSERT INTO staged_website_joint_checkout(connection_id) SELECT id FROM staged_website_connections WHERE id=?",id)]:[]),
    sql("INSERT OR IGNORE INTO staged_website_outbox(connection_id,member_id,kind) SELECT i.id,p.member_id,'request' FROM staged_website_connections w JOIN introduction_requests i ON i.id=w.id JOIN staged_website_notification_optins p ON p.member_id=? WHERE w.id=?"+relationAllowed("i"),recipientId,id)
   ]);
   if(n(result[0])===1)return {id,state:"requested"};
   const replay=await findPrevious();
   if(replay)return replay;
   fail(409,"That profile is no longer available.");
  },
  async decide(actor,id,action){
   const m=await who(actor), i=await participants(id,m);
   if(!i)fail(404,"Request not found.");
   const actions={accept:"pending_payment",decline:"declined",cancel:"cancelled"};
   if(!Object.hasOwn(actions,action)||((action==="accept"||action==="decline")&&m!==i.recipient_id))fail(403,"This decision is not available.");
   // Cancellation remains available and idempotent even if a block closed it first.
   if(action==="cancel"&&i.state==="cancelled")return {state:"cancelled"};
   const next=actions[action], cols=action==="cancel"?"('requested','pending_payment')":"('requested')";
   const to=i.requester_id===m?i.recipient_id:i.requester_id;
   const result=await db.batch([
    sql("UPDATE introduction_requests AS i SET state=?,recipient_approved_at=CASE WHEN ?='accept' THEN datetime('now') ELSE recipient_approved_at END WHERE id=? AND state IN "+cols+" AND julianday(expires_at)>julianday('now') AND EXISTS(SELECT 1 FROM staged_website_connections WHERE id=?) AND (?<>'accept' OR (requester_approved_at IS NOT NULL AND EXISTS(SELECT 1 FROM members WHERE id=requester_id AND "+active("members")+")))"+(action==="accept"?relationAllowed("i"):""),next,action,id,id,action),
    sql("INSERT OR IGNORE INTO staged_website_outbox(connection_id,member_id,kind) SELECT i.id,p.member_id,'reply' FROM introduction_requests i JOIN staged_website_notification_optins p ON p.member_id=? WHERE i.id=? AND i.state=?"+relationAllowed("i"),to,id,next)
   ]);
   if(n(result[0])!==1){
    if(action==="cancel"&&(await participants(id,m))?.state==="cancelled")return {state:"cancelled"};
    fail(409,"This request has expired or changed.");
   }
   return {state:next};
  },
  async paymentOptions(actor,id){
   const m=await who(actor), i=await participants(id,m);
   if(!i)fail(404,"Request not found.");
   return {scope:(await currentAgentPaymentScope(env,id,m))??"unavailable"};
  },
  async quote(actor,id){
   const m=await who(actor), i=await participants(id,m);
   if(!i||(!i.jointCheckout&&i.requester_id!==m))fail(404,"Request not found.");
   await requireAgentCreditScope(env,id,m);
   const intent=getIntent(i.intent_id);
   // Pilot pricing must be supplied server-side in credit units, never inferred from naira.
   let prices=env.WEBSITE_CONNECTION_PRICES;
   if(i.jointPrice==null&&typeof prices==="string"){
    try{prices=JSON.parse(prices);}catch{fail(503,"Website pricing is not configured.");}
   }
   const units=i.jointPrice??prices?.[intent?.id];
   if(intent?.ngn===null)fail(409,"This category has no approved connection fee yet.");
   if(!Number.isSafeInteger(units)||units<=0||(i.jointCheckout&&units%5!==0))fail(503,"Website pricing is not configured.");
   if(i.jointCheckout)return joint.quote(i,m,units);
   const q=uuid();
   const r=await run("INSERT INTO staged_web_connection_quotes(id,connection_id,payer_id,required_units,expires_at) SELECT ?,i.id,i.requester_id,?,datetime('now','+10 minutes') FROM introduction_requests i WHERE i.id=? AND i.requester_id=? AND i.state='pending_payment' AND julianday(i.expires_at)>julianday('now') AND i.requester_approved_at IS NOT NULL AND i.recipient_approved_at IS NOT NULL AND EXISTS (SELECT 1 FROM members WHERE id=i.recipient_id AND "+active("members")+")"+relationAllowed("i")+" AND "+sameAgentPaymentSql(env,"i"),q,units,id,m);
   if(n(r)!==1){await requireAgentCreditScope(env,id,m);fail(409,"Both people must agree before a fee can be quoted.");}
   const b=await row(websiteBalanceSql,m);
   const {unlimited}=await founderCreditState(env,m);
   return {quoteId:q,units,balance:Number(b.balance),shortfall:unlimited?0:Math.max(0,units-Number(b.balance)),...(unlimited?{unlimited:true}:{})};
  },
  async settle(actor,{connectionId,quoteId}){
   const m=await who(actor), i=await participants(connectionId,m);
   if(!i||(!i.jointCheckout&&i.requester_id!==m))fail(404,"Request not found.");
   if(i.jointCheckout)return joint.settle(i,m,quoteId);
   const receipt=async()=>founderReceipt(env,chargeReceiptView(await row(chargeReceiptSql,connectionId,m)));
   const resolved=(entry,replayed)=>({state:entry.reversalId?"credits_restored":"completed",receipt:entry,replayed});
   const previous=await receipt();
   if(previous)return resolved(previous,true);
   await requireAgentCreditScope(env,connectionId,m);
   const id=uuid();
   let outcome;
   try{
    outcome=await db.batch([
     sql("INSERT INTO staged_web_connection_spends(id,quote_id,connection_id,payer_id,units) SELECT ?,q.id,q.connection_id,q.payer_id,q.required_units FROM staged_web_connection_quotes q JOIN introduction_requests i ON i.id=q.connection_id JOIN staged_website_connections w ON w.id=i.id WHERE q.id=? AND q.connection_id=? AND q.payer_id=? AND i.state='pending_payment'"+relationAllowed("i")+" AND "+sameAgentPaymentSql(env,"i"),id,quoteId,connectionId,m),
     sql("INSERT OR IGNORE INTO staged_website_outbox(connection_id,member_id,kind) SELECT s.connection_id,o.member_id,'settled' FROM staged_web_connection_spends s JOIN introduction_requests i ON i.id=s.connection_id JOIN staged_website_notification_optins o ON o.member_id IN (i.requester_id,i.recipient_id) WHERE s.id=? AND i.state='completed'"+relationAllowed("i"),id)
    ]);
   }catch(e){
    const replay=await receipt();
    if(replay)return resolved(replay,true);
    if(/insufficient website credits/i.test(String(e)))fail(402,"Not enough website credits.");
    if(/blocked (?:pair|connection|interaction)|member block|connection unavailable|invalid web quote or consent/i.test(String(e)))fail(409,"The quote or connection is no longer payable.");
    throw e;
   }
   if(n(outcome[0])!==1){
    const replay=await receipt();
    if(replay)return resolved(replay,true);
    await requireAgentCreditScope(env,connectionId,m);
    fail(409,"The quote or connection is no longer payable.");
   }
   const confirmed=await receipt();
   if(!confirmed)fail(503,"The charge outcome could not be confirmed. Check the receipt before retrying.");
   return resolved(confirmed,false);
  },
  async contactConsent(actor,id,phone){
   const m=await who(actor), i=await participants(id,m);
   if(!i)fail(404,"Request not found.");
   if(phone===null){await run("UPDATE introduction_contact_consents SET withdrawn_at=datetime('now') WHERE introduction_id=? AND member_id=?",id,m);return;}
   if(!["pending_payment","completed"].includes(i.state))fail(409,"Contact permission requires a mutual match.");
   const secured=await seal(env,checkPhone(phone));
   const consent=await run("INSERT INTO introduction_contact_consents(introduction_id,member_id,channel,encrypted_value,encrypted_iv) SELECT ?,?,'phone',?,? WHERE EXISTS(SELECT 1 FROM introduction_requests i JOIN staged_website_connections w ON w.id=i.id WHERE i.id=? AND i.state IN ('pending_payment','completed') AND (i.requester_id=? OR i.recipient_id=?) AND NOT EXISTS (SELECT 1 FROM staged_web_connection_spends s JOIN staged_web_credit_reversals r ON r.spend_id=s.id WHERE s.connection_id=i.id)"+relationAllowed("i")+") ON CONFLICT(introduction_id,member_id) DO UPDATE SET encrypted_value=excluded.encrypted_value,encrypted_iv=excluded.encrypted_iv,approved_at=datetime('now'),withdrawn_at=NULL",id,m,secured.encrypted,secured.iv,id,m,m);
   if(n(consent)!==1)fail(409,"Contact permission requires an active mutual match.");
  },
  async getContact(actor,id){
   const m=await who(actor), i=await participants(id,m);
   if(!i)fail(404,"Request not found.");
   const other=i.recipient_id===m?i.requester_id:i.recipient_id;
   const result=await row("SELECT c.encrypted_value,c.encrypted_iv FROM introduction_contact_consents c JOIN members m ON m.id=c.member_id JOIN introduction_requests i ON i.id=c.introduction_id JOIN staged_web_connection_spends s ON s.connection_id=i.id WHERE c.introduction_id=? AND c.member_id=? AND c.withdrawn_at IS NULL AND i.state='completed' AND NOT EXISTS(SELECT 1 FROM staged_web_credit_reversals r WHERE r.spend_id=s.id) AND "+active("m")+relationAllowed("i")+" AND EXISTS(SELECT 1 FROM introduction_contact_consents mine WHERE mine.introduction_id=i.id AND mine.member_id=? AND mine.withdrawn_at IS NULL)",id,other,m);
   if(!result)return {contact:null};
   return {contact:await unseal(env,result.encrypted_value,result.encrypted_iv)};
  }
 };
}
