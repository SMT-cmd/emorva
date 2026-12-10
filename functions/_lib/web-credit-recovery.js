import {ApiError} from "./auth.js";

const isId=(value,max=80)=>typeof value==="string"&&value.length>0&&value.length<=max&&/^[A-Za-z0-9_:-]+$/.test(value);
const reasons=new Set(["service_unavailable","support_dispute","verified_error"]);

export const chargeReceiptSql=
 "SELECT s.id,s.units,s.created_at AS chargedAt,r.id AS reversalId,r.created_at AS reversedAt FROM staged_web_connection_spends s LEFT JOIN staged_web_credit_reversals r ON r.spend_id=s.id WHERE s.connection_id=? AND s.payer_id=?";
const reversalSql=
 "SELECT r.id,r.case_ref AS caseRef,r.reason,r.created_at AS reversedAt,s.units FROM staged_web_credit_reversals r JOIN staged_web_connection_spends s ON s.id=r.spend_id WHERE r.spend_id=?";
export const websiteBalanceSql=
 "SELECT COALESCE(SUM(units),0) AS balance FROM staged_website_credit_entries WHERE member_id=?";

export function chargeReceiptView(data){
 if(!data)return null;
 const {id,units,chargedAt,reversalId,reversedAt}=data;
 return {id,units,chargedAt,...(reversalId?{reversalId,reversedAt}:{})};
}

// Service-only API. Callers must derive the principal from a verified website
// session; the browser must never supply an actor, payer, or reviewer ID.
export function createWebCreditRecovery(env){
 const statement=(sql,...args)=>env.DB.prepare(sql).bind(...args);
 const first=(sql,...args)=>statement(sql,...args).first();
 async function member(actor){
  if(actor?.channel!=="website"||!isId(actor.memberId))throw new ApiError(401,"Sign in on the standalone website.");
  const row=await first("SELECT id FROM members WHERE id=? AND status='active'",actor.memberId);
  if(!row)throw new ApiError(403,"An active account is required.");
  return row.id;
 }
 async function founder(actor){
  const id=await member(actor);
  if(!await first("SELECT member_id FROM staged_founder_roles WHERE member_id=?",id))throw new ApiError(403,"Founder access is required.");
  return id;
 }
 return {
  async status(actor,connectionId){
   const payer=await member(actor);
   if(!isId(connectionId))throw new ApiError(404,"Connection not found.");
   const row=await first(`SELECT i.state,(julianday(i.expires_at)>julianday('now')) AS unexpired,
    s.id,s.units,s.created_at AS chargedAt,r.id AS reversalId,r.created_at AS reversedAt
    FROM introduction_requests i JOIN staged_website_connections w ON w.id=i.id
    LEFT JOIN staged_web_connection_spends s ON s.connection_id=i.id AND s.payer_id=i.requester_id
    LEFT JOIN staged_web_credit_reversals r ON r.spend_id=s.id
    WHERE i.id=? AND i.requester_id=?`,connectionId,payer);
   if(!row)throw new ApiError(404,"Connection not found.");
   const receipt=row.id?chargeReceiptView(row):null;
   if(receipt){
    const expected=receipt.reversalId?"cancelled":"completed";
    return {state:row.state!==expected?"needs_review":receipt.reversalId?"credits_restored":"charged",receipt};
   }
   if(row.state==="completed")return {state:"needs_review",receipt:null};
   if(row.unexpired&&row.state==="pending_payment")return {state:"not_charged",receipt:null};
   return {state:"not_payable",receipt:null};
  },
  async reverse(actor,{spendId,caseRef,reason}){
   if(env.WEBSITE_CREDIT_REVERSALS_ENABLED!=="true")throw new ApiError(503,"Credit reversals are unavailable.");
   const reviewer=await founder(actor);
   if(!isId(spendId)||typeof caseRef!=="string"||!/^[A-Za-z0-9_-]{3,80}$/.test(caseRef)||!reasons.has(reason))throw new ApiError(400,"Enter a valid charge, case reference and decision reason.");
   const read=()=>first(reversalSql,spendId);
   const resolve=(saved,replayed)=>{
    if(saved.caseRef!==caseRef||saved.reason!==reason)throw new ApiError(409,"This charge already has a different reversal decision.");
    return {state:"credits_restored",reversal:saved,replayed};
   };
   const existing=await read();
   if(existing)return resolve(existing,true);
   const id=crypto.randomUUID();
   try{
    const write=await statement(
     "INSERT INTO staged_web_credit_reversals(id,spend_id,reviewed_by,case_ref,reason) SELECT ?,s.id,?,?,? FROM staged_web_connection_spends s JOIN staged_website_connections w ON w.id=s.connection_id JOIN introduction_requests i ON i.id=w.id WHERE s.id=? AND i.state='completed' AND s.payer_id=i.requester_id",
     id,reviewer,caseRef,reason,spendId
    ).run();
    if(write?.meta?.changes===1){
     const saved=await read();
     if(saved)return resolve(saved,saved.id!==id);
    }
   }catch(error){
    const saved=await read();
    if(saved)return resolve(saved,saved.id!==id);
    if(/UNIQUE constraint failed: staged_web_credit_reversals.case_ref/i.test(String(error)))throw new ApiError(409,"This case reference is already in use.");
    throw error;
   }
   const later=await read();
   if(later)return resolve(later,later.id!==id);
   throw new ApiError(409,"A completed website charge is required.");
  },
  async exceptions(actor){
   await founder(actor);
   const data=await statement(`SELECT i.id AS connectionId,
    CASE WHEN r.id IS NOT NULL THEN 'reversal_state_mismatch' WHEN s.id IS NOT NULL THEN 'charge_state_mismatch' ELSE 'missing_charge' END AS issue
    FROM staged_website_connections w JOIN introduction_requests i ON i.id=w.id
    LEFT JOIN staged_web_connection_spends s ON s.connection_id=i.id
    LEFT JOIN staged_web_credit_reversals r ON r.spend_id=s.id
    WHERE (r.id IS NOT NULL AND i.state<>'cancelled')
       OR (s.id IS NOT NULL AND r.id IS NULL AND (i.state<>'completed' OR s.payer_id<>i.requester_id))
       OR (i.state='completed' AND s.id IS NULL)
    ORDER BY i.id LIMIT 50`).all();
   return data.results;
  }
 };
}
