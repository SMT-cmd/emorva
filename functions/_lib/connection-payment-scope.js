import {ApiError} from "./auth.js";

// This policy is opt-in for a reviewed rollout. Existing completed receipts
// are replayed before evaluating current agents or flags.
export const secureOnlyCrossAgentEnabled=env=>env.EMORVA_CROSS_AGENT_SECURE_ONLY==="true";

export class AgentPaymentScopeError extends ApiError{
 constructor(scope){
  const cross=scope==="cross_agent";
  super(409,cross?"This cross-agent connection requires Secure payment. No credits were charged.":
     "We couldn't verify the agents for this connection. No credits were charged.");
  this.code=cross?"secure_payment_required":"agent_payment_scope_unavailable";
 }
}
const aliasOk=a=>typeof a==="string"&&/^[a-z][a-z0-9_]*$/i.test(a);
function verifiedAgent(memberExpr){
 return `SELECT f.agent_id FROM referral_credit_members f
   JOIN website_verified_credit_agents a ON a.agent_id=f.agent_id
   JOIN members active_agent ON active_agent.id=a.agent_id AND active_agent.status='active'
   WHERE f.member_id=${memberExpr}`;
}
export function sameAgentPaymentSql(env,a){
 if(!secureOnlyCrossAgentEnabled(env))return "1";
 if(!aliasOk(a))throw new Error("Invalid internal connection alias.");
 return `EXISTS (${verifiedAgent(a+".requester_id")} INTERSECT ${verifiedAgent(a+".recipient_id")})`;
}

export async function currentAgentPaymentScope(env,connectionId,memberId){
 if(!secureOnlyCrossAgentEnabled(env))return "legacy";
 const a=await env.DB.prepare(`SELECT (${verifiedAgent("i.requester_id")}) initiator_agent,
      (${verifiedAgent("i.recipient_id")}) receiving_agent
    FROM introduction_requests i JOIN staged_website_connections w ON w.id=i.id
    WHERE i.id=? AND ? IN (i.requester_id,i.recipient_id)
      AND i.requester_id<>i.recipient_id AND i.state='pending_payment'
      AND i.requester_approved_at IS NOT NULL AND i.recipient_approved_at IS NOT NULL
      AND julianday(i.expires_at)>julianday('now')
      AND EXISTS (SELECT 1 FROM members a WHERE a.id=i.requester_id AND a.status='active' AND a.adult_assurance_status='passed')
      AND EXISTS (SELECT 1 FROM members b WHERE b.id=i.recipient_id AND b.status='active' AND b.adult_assurance_status='passed')
      AND NOT EXISTS (SELECT 1 FROM member_block_pairs p WHERE p.member_a=i.requester_id AND p.member_b=i.recipient_id)
      AND NOT EXISTS (SELECT 1 FROM member_block_closed_interactions c WHERE c.introduction_id=i.id)`).bind(connectionId,memberId).first();
 // A single database read ties scope disclosure to current payability.
 // No row is distinct internally from a payable row with unverifiable agents.
 if(!a)return null;
 if(!a?.initiator_agent||!a.receiving_agent)return "unavailable";
 return a.initiator_agent===a.receiving_agent?"same_agent":"cross_agent";
}
export async function requireAgentCreditScope(env,id,memberId){
 const scope=await currentAgentPaymentScope(env,id,memberId);
 if(scope===null)throw new ApiError(409,"The quote or connection is no longer payable.");
 if(scope!=="same_agent"&&scope!=="legacy")throw new AgentPaymentScopeError(scope);
 return scope;
}
