import {ApiError} from "./auth.js";
import {manualIntroInstalled} from "./paystack-introduction.js";
export function manualIntroPayables(env){
 const q=(s,...a)=>env.DB.prepare(s).bind(...a);
 const authorized=async id=>{
  if(!manualIntroInstalled(env)||!await q("SELECT 1 FROM staged_founder_roles f JOIN members m ON m.id=f.member_id WHERE f.member_id=? AND m.status IN ('active','pending')",id).first())throw new ApiError(403,"Founder access required.");
 };
 const query=`SELECT p.reference,p.agent_id AS agentId,a.display_name AS agentName,p.amount_minor AS amountMinor,
 o.amount_minor AS collectedMinor,o.platform_amount_minor AS platformGrossMinor,o.fees_minor AS providerFeesMinor,
 o.paid_ms AS paidMs,o.provider_transaction_id AS providerTransactionId,s.transfer_reference AS transferReference,s.recorded_at AS recordedAt,
 CASE WHEN o.state<>'success' THEN CASE WHEN s.reference IS NULL THEN 'held' ELSE 'settled_review' END
 WHEN s.reference IS NOT NULL THEN 'settled_recorded' ELSE 'owed' END AS state
 FROM staged_intro_manual_payables p JOIN staged_intro_manual_orders o ON o.reference=p.reference
 JOIN staged_agent_applications a ON a.member_id=p.agent_id
 LEFT JOIN staged_intro_manual_settlements s ON s.reference=p.reference AND s.agent_id=p.agent_id`;
 return {
  async list(founder){await authorized(founder);
   const {results}=await q(query+" ORDER BY CASE WHEN o.state<>'success' THEN 0 WHEN s.reference IS NULL THEN 1 ELSE 2 END,o.paid_ms DESC,p.agent_id LIMIT 100").all();
   const totals=await q(`SELECT COALESCE(SUM(CASE WHEN o.state='success' AND s.reference IS NULL THEN p.amount_minor END),0) AS owedMinor,
    COALESCE(SUM(CASE WHEN o.state<>'success' AND s.reference IS NULL THEN p.amount_minor END),0) AS heldMinor,
    COALESCE(SUM(CASE WHEN o.state='success' AND s.reference IS NOT NULL THEN p.amount_minor END),0) AS settledMinor,
    COALESCE(SUM(CASE WHEN o.state<>'success' AND s.reference IS NOT NULL THEN p.amount_minor END),0) AS settledReviewMinor
    FROM staged_intro_manual_payables p JOIN staged_intro_manual_orders o ON o.reference=p.reference
    LEFT JOIN staged_intro_manual_settlements s ON s.reference=p.reference AND s.agent_id=p.agent_id`).first();
   const {results:orders}=await q("SELECT reference,state,amount_minor AS amountMinor,provider_transaction_id AS providerTransactionId,review_reason AS reviewReason FROM staged_intro_manual_orders WHERE released_at IS NULL ORDER BY created_ms DESC LIMIT 100").all();
   const collected=await q("SELECT COUNT(*) AS orderCount,COALESCE(SUM(amount_minor),0) AS grossMinor,COALESCE(SUM(platform_amount_minor),0) AS platformGrossMinor,COALESCE(SUM(fees_minor),0) AS providerFeesMinor,COALESCE(SUM(platform_amount_minor-fees_minor),0) AS platformAfterFeesMinor FROM staged_intro_manual_orders WHERE state='success' AND released_at IS NOT NULL").first();
   return {payables:results,totals,orders,collected};
  },
  async record(founder,{reference,agentId,amountMinor,transferReference,confirmed,providerSettled}){
   await authorized(founder);
   if(confirmed!==true||providerSettled!==true||typeof reference!=="string"||!/^emorva-direct-intro-[a-f0-9-]{36}$/.test(reference)||
    typeof agentId!=="string"||agentId.length>100||!Number.isSafeInteger(amountMinor)||![450000,315000].includes(amountMinor)||
    typeof transferReference!=="string"||!/^[a-zA-Z0-9 _.-]{6,120}$/.test(transferReference.trim()))throw new ApiError(400,"Confirm the verified provider settlement and the completed external transfer.");
   const ref=transferReference.trim();
   let prior=await q("SELECT * FROM staged_intro_manual_settlements WHERE reference=? AND agent_id=?",reference,agentId).first();
   if(!prior){try{await q("INSERT INTO staged_intro_manual_settlements(reference,agent_id,amount_minor,transfer_reference,recorded_by) VALUES(?,?,?,?,?)",reference,agentId,amountMinor,ref,founder).run();}catch{/* No external action; check exact idempotent record. */}
    prior=await q("SELECT * FROM staged_intro_manual_settlements WHERE reference=? AND agent_id=?",reference,agentId).first();}
   if(!prior||prior.amount_minor!==amountMinor||prior.transfer_reference!==ref)throw new ApiError(409,"Payable is held, unavailable, or has a different settlement record.");
   return {ok:true};
  }
 };
}
