import {ApiError} from "./auth.js";
import {founderReceipt,founderSponsorships} from "./founder-credits.js";

const isId=(value,max=80)=>typeof value==="string"&&value.length>0&&value.length<=max&&/^[A-Za-z0-9_:-]+$/.test(value);
const reasons=new Set(["service_unavailable","support_dispute","verified_error"]);

export const chargeReceiptSql=
 "SELECT s.id,s.units,s.created_at AS chargedAt,r.id AS reversalId,r.created_at AS reversedAt FROM staged_website_member_receipts s LEFT JOIN staged_web_credit_reversals r ON r.spend_id=s.canonical_spend_id WHERE s.connection_id=? AND s.payer_id=?";
const reversalSql=
 "SELECT r.id,r.case_ref AS caseRef,r.reason,r.created_at AS reversedAt,s.units,p.units AS pairedUnits,s.id AS spendId,p.id AS pairedSpendId FROM staged_web_credit_reversals r JOIN staged_web_connection_spends s ON s.id=r.spend_id LEFT JOIN staged_website_joint_peer_spends p ON p.finder_spend_id=s.id JOIN staged_finance_visible_connections v ON v.connection_id=s.connection_id AND v.operator_id=? WHERE (s.id=? OR p.id=?) AND s.payer_id<>v.operator_id";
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
 async function finance(actor){
  if(env.OPERATIONS_ROLES_ENABLED!=="true")throw new ApiError(404,"Finance operations unavailable.");
  if(actor?.channel!=="website"||!isId(actor.memberId))throw new ApiError(401,"Sign in on the standalone website.");
  if(!await first("SELECT member_id FROM staged_finance_operators WHERE member_id=?",actor.memberId))throw new ApiError(403,"Active Finance access is required.");
  return actor.memberId;
 }
 async function reviewRows(actor,kind,spendId=null){
  const reviewer=await finance(actor);
  if(spendId!==null&&!isId(spendId))throw new ApiError(400,"Enter a valid receipt reference.");
  // External verified receipts never enter this credit ledger. Recognize them only to avoid a false credit exception.
  const waveReads=env.EMORVA_BW_INTRO_CHECKOUT==="enabled"||env.EMORVA_BW_INTRO_READS==="enabled"||env.EMORVA_BW_INTRO_FINANCE_REVIEW==="enabled";
  const external=waveReads?" AND NOT EXISTS(SELECT 1 FROM staged_intro_build_wave_orders b WHERE b.connection_id=i.id AND b.payer_id=i.requester_id AND b.released_at IS NOT NULL AND b.state IN ('success','refunded'))":"";
  const mismatch="(r.id IS NOT NULL AND i.state<>'cancelled') OR (s.id IS NOT NULL AND r.id IS NULL AND (i.state<>'completed' OR s.payer_id<>i.requester_id)) OR (i.state='completed' AND s.id IS NULL"+external+") OR (j.connection_id IS NOT NULL AND s.id IS NOT NULL AND (p.id IS NULL OR p.payer_id<>i.recipient_id OR p.units<>j.finder_units-j.finder_units/5))";
  const filter=kind==="exception"?mismatch:"r.id IS NULL AND s.id IS NOT NULL AND i.state='completed' AND s.payer_id=i.requester_id AND (j.connection_id IS NULL OR (p.id IS NOT NULL AND p.payer_id=i.recipient_id AND p.units=j.finder_units-j.finder_units/5))";
  // A sentinel in the *same statement* distinguishes revoked access from an empty queue.
  const data=await statement(`WITH operator AS (SELECT member_id FROM staged_finance_operators WHERE member_id=?),
   items AS (
    SELECT i.id AS connectionId,s.id AS spendId,s.units,s.created_at AS chargedAt,p.id AS pairedSpendId,p.units AS pairedUnits,
     CASE WHEN r.id IS NOT NULL THEN 'reversal_state_mismatch'
          WHEN s.id IS NOT NULL THEN 'charge_state_mismatch'
          ELSE 'missing_charge' END AS issue
    FROM operator f JOIN staged_finance_visible_connections v ON v.operator_id=f.member_id
    JOIN introduction_requests i ON i.id=v.connection_id
    LEFT JOIN staged_web_connection_spends s ON s.connection_id=i.id
    LEFT JOIN staged_web_credit_reversals r ON r.spend_id=s.id
    LEFT JOIN staged_website_joint_checkout j ON j.connection_id=i.id
    LEFT JOIN staged_website_joint_peer_spends p ON p.finder_spend_id=s.id
    WHERE (s.payer_id IS NULL OR s.payer_id<>v.operator_id) AND (${filter}) AND (? IS NULL OR s.id=? OR p.id=?)
    ORDER BY COALESCE(s.created_at,i.created_at) DESC,i.id LIMIT 50
   )
   SELECT 1 AS authorized,NULL AS connectionId,NULL AS spendId,NULL AS units,NULL AS chargedAt,NULL AS pairedSpendId,NULL AS pairedUnits,NULL AS issue FROM operator
   UNION ALL
   SELECT 0,connectionId,spendId,units,chargedAt,pairedSpendId,pairedUnits,issue FROM items`,reviewer,spendId,spendId,spendId).all();
  if(!data.results.some(r=>r.authorized===1))throw new ApiError(403,"Active Finance access is required.");
  return data.results.filter(r=>r.authorized===0);
 }
 return {
  async history(actor){
   const payer=await member(actor);
   const rows=await statement(`SELECT s.id,s.units,s.created_at AS chargedAt,r.id AS reversalId,
    r.created_at AS reversedAt,i.state
    FROM staged_website_member_receipts s JOIN introduction_requests i ON i.id=s.connection_id
    JOIN staged_website_connections w ON w.id=i.id
    LEFT JOIN staged_web_credit_reversals r ON r.spend_id=s.canonical_spend_id
    WHERE s.payer_id=? AND (s.payer_id=i.requester_id OR (s.id<>s.canonical_spend_id AND s.payer_id=i.recipient_id)) ORDER BY s.created_at DESC,s.id DESC LIMIT 50`,payer).all();
   const sponsored=await founderSponsorships(env,rows.results.map(row=>row.id));
   return {items:rows.results.map(row=>({
    state:row.state!==(row.reversalId?"cancelled":"completed")?"needs_review":row.reversalId?"credits_restored":"charged",
    receipt:{...chargeReceiptView(row),...(sponsored.has(row.id)?{founderSponsored:true}:{})},
   }))};
  },
  async status(actor,connectionId){
   const payer=await member(actor);
   if(!isId(connectionId))throw new ApiError(404,"Connection not found.");
   const row=await first(`SELECT i.state,(julianday(i.expires_at)>julianday('now')) AS unexpired,
    s.id,s.units,s.created_at AS chargedAt,r.id AS reversalId,r.created_at AS reversedAt
    FROM introduction_requests i JOIN staged_website_connections w ON w.id=i.id
    LEFT JOIN staged_website_joint_checkout j ON j.connection_id=i.id
    LEFT JOIN staged_website_member_receipts s ON s.connection_id=i.id AND s.payer_id=?
    LEFT JOIN staged_web_credit_reversals r ON r.spend_id=s.canonical_spend_id
    WHERE i.id=? AND (i.requester_id=? OR (j.connection_id IS NOT NULL AND i.recipient_id=?))`,payer,connectionId,payer,payer);
   if(!row)throw new ApiError(404,"Connection not found.");
   const receipt=row.id?await founderReceipt(env,chargeReceiptView(row)):null;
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
   const reviewer=await finance(actor);
   if(!isId(spendId)||typeof caseRef!=="string"||!/^[A-Za-z0-9_-]{3,80}$/.test(caseRef)||!reasons.has(reason))throw new ApiError(400,"Enter a valid charge, case reference and decision reason.");
   const read=()=>first(reversalSql,reviewer,spendId,spendId);
   const resolve=async(saved,replayed)=>{
    if(saved.caseRef!==caseRef||saved.reason!==reason)throw new ApiError(409,"This charge already has a different reversal decision.");
    const {pairedUnits,spendId,pairedSpendId,...rest}=saved;
    const sponsored=await founderSponsorships(env,[spendId,pairedSpendId]);
    return {state:"credits_restored",reversal:{...rest,...(pairedUnits==null?{}:{pairedUnits}),...(sponsored.has(spendId)?{restoredUnits:0}:{}),...(sponsored.has(pairedSpendId)?{pairedRestoredUnits:0}:{})},replayed};
   };
   const existing=await read();
   if(existing)return resolve(existing,true);
   const id=crypto.randomUUID();
   try{
    const write=await statement(
     "INSERT INTO staged_web_credit_reversals(id,spend_id,reviewed_by,case_ref,reason) SELECT ?,s.id,v.operator_id,?,? FROM staged_web_connection_spends s JOIN staged_finance_visible_connections v ON v.connection_id=s.connection_id AND v.operator_id=? JOIN introduction_requests i ON i.id=v.connection_id LEFT JOIN staged_website_joint_peer_spends p ON p.finder_spend_id=s.id WHERE (s.id=? OR p.id=?) AND i.state='completed' AND s.payer_id=i.requester_id",
     id,caseRef,reason,reviewer,spendId,spendId
    ).run();
    if(write?.meta?.changes===1){
     const saved=await read();
     if(saved)return resolve(saved,saved.id!==id);
    }
   }catch(error){
    const saved=await read();
    if(saved)return resolve(saved,saved.id!==id);
    if(/UNIQUE constraint failed: staged_web_credit_reversals.case_ref/i.test(String(error)))throw new ApiError(409,"This case reference is already in use.");
    if(/eligible Finance case required/i.test(String(error)))throw new ApiError(409,"An eligible Finance case is required.");
    throw error;
   }
   const later=await read();
   if(later)return resolve(later,later.id!==id);
   await finance(actor);
   throw new ApiError(409,"An eligible completed website charge is required.");
  },
  async buildWaveReview(actor){
   const reviewer=await finance(actor);
   if(env.EMORVA_BW_INTRO_FINANCE_REVIEW!=="enabled")return null;
   // Scope and a sentinel are evaluated in the same statement. No contact data, buyer IDs, or refund operations.
   const data=await statement(`WITH operator AS (SELECT member_id FROM staged_finance_operators WHERE member_id=?),
    cases AS (SELECT b.reference,b.attempt_ref AS attemptRef,b.amount_minor AS amountMinor,b.provider,b.last_event_at AS verifiedAt,
     CASE WHEN b.invalidated=1 THEN 'consent_changed' ELSE 'release_ineligible' END AS reason
     FROM operator f JOIN staged_finance_visible_connections v ON v.operator_id=f.member_id
     JOIN staged_intro_build_wave_orders b ON b.connection_id=v.connection_id
     WHERE b.state='success' AND b.released_at IS NULL AND b.attempt_ref IS NOT NULL
     ORDER BY b.last_event_at DESC,b.reference LIMIT 50)
    SELECT 1 AS authorized,NULL AS reference,NULL AS attemptRef,NULL AS amountMinor,NULL AS provider,NULL AS verifiedAt,NULL AS reason FROM operator
    UNION ALL SELECT 0,reference,attemptRef,amountMinor,provider,verifiedAt,reason FROM cases`,reviewer).all();
   if(!data.results.some(r=>r.authorized===1))throw new ApiError(403,"Active Finance access is required.");
   return data.results.filter(r=>r.authorized===0).map(({authorized,...item})=>item);
  },
  async exceptions(actor){
   return (await reviewRows(actor,"exception")).map(({connectionId,issue})=>({connectionId,issue}));
  },
  async reviewQueue(actor,spendId=null){
   const rows=await reviewRows(actor,"eligible",spendId);
   const sponsored=await founderSponsorships(env,rows.flatMap(row=>[row.spendId,row.pairedSpendId]));
   return rows.map(({connectionId,spendId,units,chargedAt,pairedSpendId,pairedUnits})=>({connectionId,spendId,units,chargedAt,...(pairedSpendId?{pairedSpendId,pairedUnits}:{}),...(sponsored.has(spendId)?{founderSponsored:true}:{}),...(sponsored.has(pairedSpendId)?{pairedFounderSponsored:true}:{})}));
  }
 };
}
