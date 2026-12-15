import {ApiError} from "./auth.js";
import {founderCreditState,founderEntitledSql,founderReceipt} from "./founder-credits.js";
import {chargeReceiptSql,chargeReceiptView,websiteBalanceSql} from "./web-credit-recovery.js";
import {requireAgentCreditScope,sameAgentPaymentSql} from "./connection-payment-scope.js";

// All joins use the connection's stored participants. The signed website session
// identifies the actor; a browser can neither select a payer nor supply prices.
const payable=`
 i.state='pending_payment' AND i.requester_id<>i.recipient_id
 AND i.requester_approved_at IS NOT NULL AND i.recipient_approved_at IS NOT NULL
 AND julianday(i.expires_at)>julianday('now')
 AND EXISTS (SELECT 1 FROM members a WHERE a.id=i.requester_id AND a.status='active' AND a.adult_assurance_status='passed')
 AND EXISTS (SELECT 1 FROM members b WHERE b.id=i.recipient_id AND b.status='active' AND b.adult_assurance_status='passed')
 AND NOT EXISTS (SELECT 1 FROM member_block_pairs p WHERE p.member_a=i.requester_id AND p.member_b=i.recipient_id)
 AND NOT EXISTS (SELECT 1 FROM member_block_closed_interactions x WHERE x.introduction_id=i.id)`;

const currentConfirm=`SELECT c.payer_id,c.quote_id,q.expires_at
 FROM staged_website_joint_consents c JOIN staged_web_connection_quotes q ON q.id=c.quote_id
 WHERE c.connection_id=? AND julianday(q.expires_at)>julianday('now')`;
const unavailable=()=>new ApiError(409,"The quote or connection is no longer payable.");
export const jointCheckoutEnabled=env=>env.WEBSITE_TWO_PAYER_CHECKOUT_ENABLED==="true";

export function createWebsiteJointCheckout(env){
 const db=env.DB;
 const agentScope=sameAgentPaymentSql(env,"i");
 const sql=(q,...args)=>db.prepare(q).bind(...args);
 const receipt=async(id,member)=>founderReceipt(env,chargeReceiptView(await sql(chargeReceiptSql,id,member).first()));
 const resolved=(entry,replayed)=>({state:entry.reversalId?"credits_restored":"completed",receipt:entry,replayed});
 function requireEnabled(){if(!jointCheckoutEnabled(env))throw new ApiError(404,"This connection's checkout is currently unavailable.");}
 return {
  async quote(connection,member,configuredUnits){
   requireEnabled();
   const {id,requester_id:finder,recipient_id:target}=connection;
   await requireAgentCreditScope(env,id,member);
   const quoteId=crypto.randomUUID();
   await db.batch([
    sql(`UPDATE staged_website_joint_checkout SET finder_units=?
     WHERE connection_id=? AND finder_units IS NULL
      AND EXISTS (SELECT 1 FROM introduction_requests i WHERE i.id=? AND ${payable} AND ${agentScope})`,configuredUnits,id,id),
    sql(`INSERT INTO staged_web_connection_quotes(id,connection_id,payer_id,required_units,expires_at)
     SELECT ?,i.id,?,CASE WHEN i.requester_id=? THEN j.finder_units ELSE j.finder_units-j.finder_units/5 END,
      CASE WHEN julianday(i.expires_at)<julianday('now','+10 minutes') THEN i.expires_at ELSE datetime('now','+10 minutes') END
     FROM staged_website_joint_checkout j JOIN introduction_requests i ON i.id=j.connection_id
     WHERE i.id=? AND ? IN (i.requester_id,i.recipient_id) AND j.finder_units IS NOT NULL AND ${payable} AND ${agentScope}
      AND NOT EXISTS (SELECT 1 FROM (${currentConfirm}) existing WHERE existing.payer_id=?)`,quoteId,member,member,id,member,id,member)
   ]);
   const status=await sql(`WITH confirmed AS (${currentConfirm}) SELECT q.id AS quoteId,q.required_units AS units,q.expires_at AS expiresAt,
     EXISTS(SELECT 1 FROM confirmed WHERE payer_id=?) AS confirmed,
     EXISTS(SELECT 1 FROM confirmed WHERE payer_id=?) AS peerConfirmed
    FROM staged_web_connection_quotes q JOIN introduction_requests i ON i.id=q.connection_id
    WHERE q.id=COALESCE((SELECT quote_id FROM confirmed WHERE payer_id=?),?)
     AND q.connection_id=? AND q.payer_id=? AND julianday(q.expires_at)>julianday('now') AND ${payable} AND ${agentScope}
   `,id,member,member===finder?target:finder,member,quoteId,id,member).first();
   if(!status){await requireAgentCreditScope(env,id,member);throw unavailable();}
   const {balance}=await sql(websiteBalanceSql,member).first();
   const {unlimited}=await founderCreditState(env,member);
   return {checkoutMode:"two_payer",role:member===finder?"finder":"available_member",
    ...status,confirmed:Boolean(status.confirmed),peerConfirmed:Boolean(status.peerConfirmed),balance:Number(balance),
    shortfall:unlimited?0:Math.max(0,status.units-Number(balance)),...(unlimited?{unlimited:true}:{})};
  },
  async settle(connection,member,quoteId){
   const {id}=connection;
   const recorded=await receipt(id,member);
   if(recorded)return resolved(recorded,true);
   requireEnabled();
   await requireAgentCreditScope(env,id,member);
   const spendId=crypto.randomUUID();
   let outcome;
   try{
    outcome=await db.batch([
     sql(`INSERT INTO staged_website_joint_consents(connection_id,payer_id,quote_id)
      SELECT i.id,q.payer_id,q.id
      FROM staged_website_joint_checkout j JOIN introduction_requests i ON i.id=j.connection_id
      JOIN staged_web_connection_quotes q ON q.connection_id=i.id AND q.id=? AND q.payer_id=?
      WHERE i.id=? AND q.payer_id IN (i.requester_id,i.recipient_id) AND ${payable} AND ${agentScope}
       AND q.required_units=CASE WHEN q.payer_id=i.requester_id THEN j.finder_units ELSE j.finder_units-j.finder_units/5 END
       AND julianday(q.expires_at)>julianday('now')
       AND (${founderEntitledSql("q.payer_id")} OR (SELECT COALESCE(SUM(units),0) FROM staged_website_credit_entries e WHERE e.member_id=q.payer_id)>=q.required_units)
      ON CONFLICT(connection_id,payer_id) DO UPDATE SET quote_id=excluded.quote_id,confirmed_at=datetime('now')
       WHERE EXISTS (SELECT 1 FROM staged_web_connection_quotes prev
        WHERE prev.id=staged_website_joint_consents.quote_id AND julianday(prev.expires_at)<=julianday('now'))`,quoteId,member,id),
     sql(`INSERT INTO staged_web_connection_spends(id,quote_id,connection_id,payer_id,units)
      SELECT ?,finder_quote_id,connection_id,requester_id,finder_units FROM staged_website_joint_ready j
      WHERE j.connection_id=? AND ? IN (j.requester_id,j.recipient_id)
       AND (CASE WHEN ?=j.requester_id THEN j.finder_quote_id ELSE j.recipient_quote_id END)=?
       AND NOT EXISTS (SELECT 1 FROM staged_web_connection_spends old WHERE old.connection_id=j.connection_id)
       AND EXISTS (SELECT 1 FROM introduction_requests i WHERE i.id=j.connection_id AND i.state='pending_payment' AND ${agentScope})`,spendId,id,member,member,quoteId),
     sql(`INSERT OR IGNORE INTO staged_website_outbox(connection_id,member_id,kind)
      SELECT i.id,o.member_id,'settled' FROM staged_web_connection_spends s
      JOIN introduction_requests i ON i.id=s.connection_id
      JOIN staged_website_notification_optins o ON o.member_id IN (i.requester_id,i.recipient_id)
      WHERE s.id=? AND i.state='completed'`,spendId)
    ]);
   }catch(error){
    const later=await receipt(id,member);
    if(later)return resolved(later,true);
    if(/joint participant shortfall|insufficient website credits/i.test(String(error))){
     const balance=await sql(websiteBalanceSql,member).first();
     const quote=await sql("SELECT required_units FROM staged_web_connection_quotes WHERE id=? AND payer_id=? AND connection_id=?",quoteId,member,id).first();
     if(quote&&!(await founderCreditState(env,member)).unlimited&&Number(balance.balance)<quote.required_units)throw new ApiError(402,"Not enough website credits.");
     throw new ApiError(409,"Both credit balances must cover their fees. No credits were charged.");
    }
    if(/invalid (?:joint checkout|web quote or) consent|connection unavailable/i.test(String(error)))throw unavailable();
    throw error;
   }
   const saved=await receipt(id,member);
   if(saved)return resolved(saved,Number(outcome[1]?.meta?.changes)!==1);
   const pending=await sql(`SELECT q.required_units AS units FROM staged_web_connection_quotes q
    JOIN introduction_requests i ON i.id=q.connection_id JOIN staged_website_joint_checkout j ON j.connection_id=i.id
    WHERE q.id=? AND q.payer_id=? AND i.id=? AND ${payable} AND ${agentScope}
     AND julianday(q.expires_at)>julianday('now')`,quoteId,member,id).first();
   if(!pending){
    // Another request may have completed after our initial receipt read.
    const later=await receipt(id,member);
    if(later)return resolved(later,true);
    await requireAgentCreditScope(env,id,member);
    throw unavailable();
   }
   const confirmed=await sql("SELECT 1 AS ok FROM ("+currentConfirm+") WHERE payer_id=? AND quote_id=?",id,member,quoteId).first();
   if(confirmed)return {state:"awaiting_peer",replayed:Number(outcome[0]?.meta?.changes)!==1};
   const {balance}=await sql(websiteBalanceSql,member).first();
   if(!(await founderCreditState(env,member)).unlimited&&Number(balance)<pending.units)throw new ApiError(402,"Not enough website credits.");
   throw unavailable();
  },
 };
}
