import { ApiError } from "./auth.js";
import { agentSignupProvenanceEnabled } from "./agent-onboarding.js";
import { agentMeasurementEnabled } from "./crown-agent-measurement.js";
import { crownRules, crownStore, liveCrownConfig } from "./crown-build-wave.js";

const maxRows=1000,batchSize=75;
const categories=new Set(["advertising","event_operations","verification","support","other_direct"]);
const int=n=>Number.isSafeInteger(n)&&n>=0;
const ref=s=>typeof s==="string"&&/^[A-Za-z][A-Za-z0-9._:-]{2,95}$/.test(s);
const alias=s=>typeof s==="string"&&/^(?:[a-f0-9]{8}|[a-f0-9]{10}|[a-f0-9]{12}|[a-f0-9]{16})$/.test(s);
const safe=n=>{if(n<0n||n>BigInt(Number.MAX_SAFE_INTEGER))throw new ApiError(400,"Amount is outside the supported integer range.");return Number(n);};
const sum=values=>safe(values.reduce((a,n)=>a+BigInt(n),0n));
const ordered=(a,b)=>a<b?-1:a>b?1:0;
const digest=async value=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(value)))),x=>x.toString(16).padStart(2,"0")).join("");
export const rewardReviewEnabled=env=>env.CROWN_AGENT_SURPLUS_SCHEMA==="ready" &&
 env.CROWN_AGENT_SURPLUS_REVIEW==="approved" && agentSignupProvenanceEnabled(env) && agentMeasurementEnabled(env);

export function allocatePool(poolMinor,counts){
 if(!int(poolMinor)||!Array.isArray(counts)||counts.some(x=>!alias(x.alias)||!int(x.qualifying)||!x.qualifying)||
  new Set(counts.map(x=>x.alias)).size!==counts.length)throw new ApiError(400,"Invalid qualification counts.");
 const total=counts.reduce((a,x)=>a+BigInt(x.qualifying),0n);
 if(total===0n)return [];
 const rows=counts.map(x=>{const weight=BigInt(poolMinor)*BigInt(x.qualifying);return {...x,rewardMinor:safe(weight/total),remainder:weight%total};});
 rows.sort((a,b)=>a.remainder===b.remainder?ordered(a.alias,b.alias):a.remainder>b.remainder?-1:1);
 const leftover=poolMinor-sum(rows.map(x=>x.rewardMinor));
 for(let i=0;i<leftover;i++)rows[i].rewardMinor++;
 return rows.sort((a,b)=>ordered(a.alias,b.alias)).map(({remainder,...x})=>x);
}

const ngn=k=>Math.floor(k/100)+"."+String(k%100).padStart(2,"0");
export function requiredRulesLines(threshold,prizeMinor){
 if(!int(threshold)||!threshold||!int(prizeMinor)||!prizeMinor)
   throw new ApiError(400,"A published vote threshold and fixed prize are required.");
 return [
  "Agent recruitment pool: 15% of positive reconciled campaign surplus.",
  "Agent recruitment qualification: "+threshold+" individually qualifying on-time paid votes per verified recruited entrant.",
  "Organizer-funded fixed prize: NGN "+ngn(prizeMinor)+".",
 ];
}
export const rewardConsentInstalled=env=>env.CROWN_AGENT_SURPLUS_SCHEMA==="ready";
export function publishedRewardPolicy(rules){
 if(!rules?.content)return false;
 const lines=rules.content.split(/\r?\n/);
 const threshold=lines.filter(x=>/^Agent recruitment qualification: [1-9]\d* individually qualifying on-time paid votes per verified recruited entrant\.$/.test(x));
 const prize=lines.filter(x=>/^Organizer-funded fixed prize: NGN (?:0|[1-9]\d*)\.\d{2}\.$/.test(x));
 if(threshold.length!==1||prize.length!==1||
    lines.filter(x=>x.startsWith("Agent recruitment qualification:")).length!==1||
    lines.filter(x=>x.startsWith("Organizer-funded fixed prize:")).length!==1||
    lines.filter(x=>x.startsWith("Agent recruitment pool:")).length!==1)return false;
 const thresholdCount=Number(threshold[0].split(" ")[3]), prizeMinor=Number(prize[0].split(" ")[4].slice(0,-1).replace(".",""));
 try{return requiredRulesLines(thresholdCount,prizeMinor).every(line=>lines.includes(line));}catch{return false;}
}
export async function ownRewardConsent(db,round,member){
 return !!await db.prepare(`SELECT 1 AS opted FROM crown_agent_reward_consents c
  JOIN crown_entries e ON e.round_id=c.round_id AND e.slug=c.slug
  WHERE c.round_id=? AND e.member_id=? AND e.withdrawn_ms IS NULL`).bind(round,member).first();
}
export async function setRewardConsent({db,env,round,rules,memberId,optedIn,rulesDigest,now}){
 if(!rewardConsentInstalled(env)||!memberId||typeof optedIn!=="boolean")throw new ApiError(404,"Reward review preference unavailable.");
 if(!optedIn){
  await db.prepare(`DELETE FROM crown_agent_reward_consents WHERE round_id=? AND slug IN
    (SELECT slug FROM crown_entries WHERE round_id=? AND member_id=?)`).bind(round.id,round.id,memberId).run();
  return;
 }
 if(!rewardReviewEnabled(env)||now>=round.closes_ms||rulesDigest!==rules?.digest||!publishedRewardPolicy(rules))
  throw new ApiError(409,"The published reward preference is not available.");
 const proof=await env.DB.prepare(`SELECT 1 AS eligible FROM agent_signup_provenance p
  JOIN referral_credit_members l ON l.member_id=p.member_id AND l.agent_id=p.agent_id
  JOIN website_verified_credit_agents a ON a.agent_id=p.agent_id JOIN members m ON m.id=p.member_id
  WHERE p.member_id=? AND p.consent_version=1 AND p.source='verified_email_signup'
    AND m.status='active' AND m.adult_assurance_status='passed'`).bind(memberId).first();
 if(!proof)throw new ApiError(409,"No eligible optional signup-link evidence is available.");
 const result=await db.prepare(`INSERT OR IGNORE INTO crown_agent_reward_consents(round_id,slug,rules_digest,agreed_ms)
   SELECT e.round_id,e.slug,?,? FROM crown_entries e
   JOIN crown_agent_measurement_consents c ON c.round_id=e.round_id AND c.slug=e.slug
   WHERE e.round_id=? AND e.member_id=? AND e.withdrawn_ms IS NULL`).bind(rules.digest,now,round.id,memberId).run();
 if(!result.meta?.changes&&!await ownRewardConsent(db,round.id,memberId))
  throw new ApiError(409,"Choose the separate private agent reporting preference first.");
}
function inputsCheck(input,round,rules,orders){
 if(!input||input.round!==round.id||input.rulesDigest!==rules.digest||input.ownerReviewed!==true)
  throw new ApiError(409,"Confirm the published rules and owner review.");
 if(!publishedRewardPolicy(rules))throw new ApiError(409,"A single approved reward policy is required.");
 const lines=requiredRulesLines(input.threshold,input.prizeMinor);
 const ruleLines=rules.content.split(/\r?\n/);
 if(lines.some(line=>!ruleLines.includes(line)))throw new ApiError(409,"The threshold, prize and shared pool must be explicitly published in the approved rules.");
 if(!int(input.reserveMinor)||!Array.isArray(input.directCosts)||input.directCosts.length>100||
  !Array.isArray(input.orders)||input.orders.length>maxRows||input.costsComplete!==true)
  throw new ApiError(400,"Supply the complete documented campaign budget and reconciliation.");
 const used=new Set();
 const take=value=>{if(!ref(value)||used.has(value))throw new ApiError(400,"Use a unique opaque evidence reference for each financial item.");used.add(value);return value;};
 const budget={policyEvidence:take(input.policyEvidence),prizeEvidence:take(input.prizeEvidence),
  reserveEvidence:take(input.reserveEvidence),costsEvidence:take(input.costsEvidence),
  finalizationEvidence:take(input.finalizationEvidence)};
 const costs=input.directCosts.map(x=>{
  if(!x||!categories.has(x.category)||!int(x.amountMinor)||!x.amountMinor)
    throw new ApiError(400,"Enter positive direct costs in the permitted categories.");
  return {category:x.category,amountMinor:x.amountMinor,evidence:take(x.evidence)};
 });
 const byRef=new Map();
 const approved=new Set(orders.map(x=>x.reference));
 for(const row of input.orders){
  if(!row||!approved.has(row.reference)||byRef.has(row.reference)||!int(row.grossMinor)||!int(row.refundMinor)||
   !int(row.feeMinor)||row.refundMinor>row.grossMinor||!["clear","self_funded","suspicious","unverified"].includes(row.supporterReview))
      throw new ApiError(400,"Order reconciliation is invalid or duplicated.");
  const normalized={reference:row.reference,grossMinor:row.grossMinor,refundMinor:row.refundMinor,feeMinor:row.feeMinor,
   paymentEvidence:take(row.paymentEvidence),feeEvidence:take(row.feeEvidence),
   ...(row.refundMinor>0?{refundEvidence:take(row.refundEvidence)}:{}),
   supporterReview:row.supporterReview,reviewEvidence:take(row.reviewEvidence)};
  byRef.set(row.reference,normalized);
 }
 return {round:round.id,rulesDigest:rules.digest,ownerReviewed:true,threshold:input.threshold,prizeMinor:input.prizeMinor,
  reserveMinor:input.reserveMinor,costsComplete:true,...budget,directCosts:costs.sort((a,b)=>ordered(a.evidence,b.evidence)),orders:[...byRef.values()].sort((a,b)=>ordered(a.reference,b.reference)),byRef};
}

// Never used by the public leaderboard or contest winner. All finance is
// evidence supplied by the founder; this only computes a private review.
export function reviewRewardPlan({round,rules,orders,eligible,input,now}){
 if(!int(now)||now<=round.closes_ms)throw new ApiError(409,"Review rewards only after the competition closes.");
 if(orders.length>maxRows||eligible.length>maxRows)throw new ApiError(409,"No partial campaign review is supported.");
 const normalized=inputsCheck(input,round,rules,orders);
 const rows=normalized.byRef;
 const reasons=new Set(), counts=new Map(), eligibleBySlug=new Map(eligible.map(x=>[x.slug,x]));
 const tally=new Map();
 for(const order of orders){
  const row=rows.get(order.reference);
  if(!row){reasons.add("missing_order_reconciliation");continue;}
  if(!int(order.amount_minor)||order.amount_minor!==order.votes*5000||!int(order.votes))reasons.add("invalid_order_amount");
  if(order.state==="success"||order.state==="refunded"){
    if(row.grossMinor!==order.amount_minor||row.refundMinor!==(order.state==="refunded"?order.amount_minor:0))
      reasons.add("provider_ledger_mismatch");
  }else if(order.state==="failed"||order.state==="cancelled"){
    if(row.grossMinor!==0||row.refundMinor!==0)reasons.add("unexpected_charge");
  }else{reasons.add("unresolved_payment");continue;}
  if(row.supporterReview!=="clear"){reasons.add("supporter_review_required");continue;}
  if(order.state!=="success")continue;
  if(order.reversed_ms!==null||order.rules_digest!==rules.digest||order.opens_ms!==round.opens_ms||
    order.closes_ms!==round.closes_ms||!int(order.paid_ms)||order.paid_ms<order.created_ms||
    order.paid_ms<round.opens_ms||order.paid_ms>=round.closes_ms||order.provider_paid_ms!==order.paid_ms||
    !int(order.provider_verified_ms)||order.provider_verified_ms<order.paid_ms){
    reasons.add("unreliable_payment_time");continue;
  }
  if(order.buyer===order.entrantMember){reasons.add("self_funded_vote");continue;}
  const person=eligibleBySlug.get(order.slug);
  if(!person)continue;
  if(order.buyer===person.agentId){reasons.add("agent_funded_vote");continue;}
  tally.set(order.slug,sum([tally.get(order.slug)||0,order.votes]));
 }
 const gross=sum(normalized.orders.map(x=>x.grossMinor)), refunds=sum(normalized.orders.map(x=>x.refundMinor)), fees=sum(normalized.orders.map(x=>x.feeMinor));
 const directCosts=sum(normalized.directCosts.map(x=>x.amountMinor));
 const outflows=sum([refunds,fees,normalized.prizeMinor,directCosts,normalized.reserveMinor]);
 const surplus=BigInt(gross)-BigInt(outflows), positive=safe(surplus>0n?surplus:0n);
 for(const entrant of eligible){
  if((tally.get(entrant.slug)||0)<normalized.threshold)continue;
  if(!alias(entrant.alias)){reasons.add("missing_verified_agent_alias");continue;}
  counts.set(entrant.alias,(counts.get(entrant.alias)||0)+1);
 }
 const totalEligible=sum([...counts.values()]);
 const clean=reasons.size===0;
 const pool=clean?safe(BigInt(positive)*15n/100n):0;
 const status=!clean?"review":!positive?"no_surplus":!totalEligible?"no_eligible":"provisional";
 const allocations=status==="provisional"?allocatePool(pool,[...counts].map(([alias,qualifying])=>({alias,qualifying}))):[];
 const {byRef,...auditedInputs}=normalized;
 return {auditedInputs,status,reasons:[...reasons].sort(),totals:{grossMinor:gross,refundMinor:refunds,feeMinor:fees,
  prizeMinor:normalized.prizeMinor,directCostsMinor:directCosts,disputeReserveMinor:normalized.reserveMinor,
  surplusMinor:Number(surplus),positiveSurplusMinor:positive,poolMinor:pool,qualifiedEntrants:clean?totalEligible:null,
  unallocatedMinor:pool-sum(allocations.map(x=>x.rewardMinor))},allocations,payable:false};
}

export async function loadRewardReview({env,origin,roundId,now}){
 if(!rewardReviewEnabled(env)||!/^([a-z0-9-]{1,48})$/.test(roundId||""))
  throw new ApiError(404,"Private reward review is unavailable.");
 const config=liveCrownConfig(env,origin);
 if(!config)throw new ApiError(404,"Private reward review is unavailable.");
 const db=await crownStore(config);
 const round=await db.prepare("SELECT id,opens_ms,closes_ms,enabled FROM crown_rounds WHERE id=?").bind(roundId).first();
 const rules=await crownRules(db,round,env,now);
 if(!round||!rules||now<=round.closes_ms)throw new ApiError(409,"A closed campaign with approved published rules is required.");
 const {results:orders}=await db.prepare(`SELECT o.reference,o.round_id,o.slug,o.buyer,o.votes,o.amount_minor,o.state,o.paid_ms,
   o.reversed_ms,o.created_ms,o.opens_ms,o.closes_ms,o.rules_digest,o.provider_paid_ms,o.provider_verified_ms,
   o.provider_ref,o.provider,o.account,o.version,e.member_id AS entrantMember
   FROM crown_live_orders o JOIN crown_entries e ON e.round_id=o.round_id AND e.slug=o.slug
   WHERE o.round_id=? ORDER BY o.reference LIMIT ?`).bind(roundId,maxRows+1).all();
 const {results:opted}=await db.prepare(`SELECT e.slug,e.member_id,c.agreed_ms,r.agreed_ms AS reward_agreed_ms
   FROM crown_agent_measurement_consents c JOIN crown_entries e ON e.round_id=c.round_id AND e.slug=c.slug
   JOIN crown_agent_reward_consents r ON r.round_id=e.round_id AND r.slug=e.slug
   WHERE c.round_id=? AND r.rules_digest=? AND r.agreed_ms<? AND e.approved_ms IS NOT NULL
   AND e.withdrawn_ms IS NULL ORDER BY e.slug LIMIT ?`).bind(roundId,rules.digest,round.closes_ms,maxRows+1).all();
 if(orders.length>maxRows||opted.length>maxRows)throw new ApiError(409,"This campaign exceeds the review limit; no partial summary is available.");
 const eligible=[];
 for(let i=0;i<opted.length;i+=batchSize){
   const batch=opted.slice(i,i+batchSize), byId=new Map(batch.map(x=>[x.member_id,x]));
   const {results}=await env.DB.prepare(`SELECT l.member_id,l.agent_id,al.alias,
      unixepoch(l.created_at)*1000 AS linked_ms,unixepoch(p.captured_at)*1000 AS proof_ms
      FROM referral_credit_members l JOIN website_verified_credit_agents a ON a.agent_id=l.agent_id
      JOIN agent_signup_provenance p ON p.member_id=l.member_id AND p.agent_id=l.agent_id
      JOIN members m ON m.id=l.member_id LEFT JOIN agent_onboarding_aliases al ON al.agent_id=a.agent_id
      WHERE m.status='active' AND m.adult_assurance_status='passed' AND p.source='verified_email_signup'
      AND p.consent_version=1 AND l.member_id IN (${batch.map(()=>"?").join(",")}) ORDER BY l.member_id`).bind(...batch.map(x=>x.member_id)).all();
   for(const x of results){
    const y=byId.get(x.member_id);
    if(y&&int(x.linked_ms)&&int(x.proof_ms)&&x.proof_ms>=x.linked_ms&&x.proof_ms<Math.floor(Math.min(y.agreed_ms,y.reward_agreed_ms)/1000)*1000)
      eligible.push({slug:y.slug,agentId:x.agent_id,alias:x.alias});
   }
 }
 eligible.sort((a,b)=>ordered(a.slug,b.slug));
 const sourceDigest=await digest({round,rules:rules.digest,orders,eligible});
 return {db,round,rules,orders,eligible,sourceDigest};
}
export async function saveRewardReview({env,origin,founderId,input,now=Date.now()}){
 if(!founderId)throw new ApiError(403,"Sign in as the founder.");
 const source=await loadRewardReview({env,origin,roundId:input?.round,now});
 if(input.sourceDigest!==source.sourceDigest)throw new ApiError(409,"Campaign data changed. Refresh and reconcile again.");
 const plan=reviewRewardPlan({...source,input,now});
 const check=await loadRewardReview({env,origin,roundId:source.round.id,now});
 if(check.sourceDigest!==source.sourceDigest)throw new ApiError(409,"Campaign data changed during review. Try again.");
 const {auditedInputs,...review}=plan,id=crypto.randomUUID(),inputDigest=await digest(auditedInputs);
 await source.db.prepare(`INSERT OR IGNORE INTO crown_agent_surplus_reviews(id,round_id,founder_id,created_ms,rules_digest,
  source_digest,input_digest,result,inputs_json,result_json) VALUES(?,?,?,?,?,?,?,?,?,?)`).bind(id,source.round.id,founderId,now,
  source.rules.digest,source.sourceDigest,inputDigest,review.status,JSON.stringify(auditedInputs),JSON.stringify(review)).run();
 const stored=await source.db.prepare(`SELECT id,result_json FROM crown_agent_surplus_reviews
   WHERE round_id=? AND source_digest=? AND input_digest=?`).bind(source.round.id,source.sourceDigest,inputDigest).first();
 if(!stored)throw new ApiError(409,"Review could not be saved.");
 return {id:stored.id,...JSON.parse(stored.result_json)};
}
