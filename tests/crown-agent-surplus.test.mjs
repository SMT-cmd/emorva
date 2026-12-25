import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {binding} from "./helpers/d1-sqlite.js";
import {allocatePool,requiredRulesLines,publishedRewardPolicy,reviewRewardPlan,rewardReviewEnabled,
 saveRewardReview,setRewardConsent,ownRewardConsent,loadRewardReview} from "../functions/_lib/crown-agent-surplus.js";
import {onRequestGet,onRequestPost} from "../functions/api/crown-agent-surplus.js";
const close=Date.UTC(2027,0,1), open=close-86400000, now=close+180000, digest="a".repeat(64);
const round={id:"round",opens_ms:open,closes_ms:close,enabled:1};
const rules={digest,content:requiredRulesLines(10,10000).join("\n")};
const makeOrder=(reference,slug,member,{votes=10,state="success",buyer="different-buyer",...rest}={})=>({
 reference,round_id:"round",slug,buyer,votes,amount_minor:votes*5000,state,
 paid_ms:close-1000,reversed_ms:null,created_ms:open,opens_ms:open,closes_ms:close,rules_digest:digest,
 provider_paid_ms:close-1000,provider_verified_ms:now,entrantMember:member,...rest});
const makeInput=orders=>({round:"round",rulesDigest:digest,threshold:10,prizeMinor:10000,reserveMinor:2000,costsComplete:true,ownerReviewed:true,
 policyEvidence:"approved-policy",prizeEvidence:"paid-prize-1",reserveEvidence:"reserve-1",costsEvidence:"costs-reviewed-1",
 finalizationEvidence:"finalization-reviewed-1",directCosts:[{category:"advertising",amountMinor:500,evidence:"ad-spend-1"}],
 orders:orders.map((o,i)=>({reference:o.reference,grossMinor:["success","refunded"].includes(o.state)?o.amount_minor:0,
 refundMinor:o.state==="refunded"?o.amount_minor:0,feeMinor:200,paymentEvidence:"payment-line-"+i,
 refundEvidence:"refund-line-"+i,feeEvidence:"fee-line-"+i,supporterReview:"clear",reviewEvidence:"supporter-line-"+i}))});
const people=[{slug:"a1",agentId:"agent-a",alias:"aaaa0001"},{slug:"a2",agentId:"agent-a",alias:"aaaa0001"},{slug:"b1",agentId:"agent-b",alias:"bbbb0001"}];
const baseOrders=[makeOrder("order-1","a1","one"),makeOrder("order-2","a2","two"),makeOrder("order-3","b1","three"),
 makeOrder("order-4","a2","two",{votes:4,state:"refunded",reversed_ms:close-500}),
 makeOrder("order-5","b1","three",{votes:2,state:"failed",paid_ms:null})];
const quote=(orders=baseOrders,input=makeInput(orders),eligible=people,r=rules)=>reviewRewardPlan({round,rules:r,orders,eligible,input,now});
test("one exact shared 15% pool after refunds, fees, prize, reserve and costs once",()=>{
 const q=quote();
 assert.equal(q.status,"provisional");
 assert.deepEqual(q.totals,{grossMinor:170000,refundMinor:20000,feeMinor:1000,prizeMinor:10000,directCostsMinor:500,
 disputeReserveMinor:2000,surplusMinor:136500,positiveSurplusMinor:136500,poolMinor:20475,qualifiedEntrants:3,unallocatedMinor:0});
 assert.deepEqual(q.allocations,[{alias:"aaaa0001",qualifying:2,rewardMinor:13650},{alias:"bbbb0001",qualifying:1,rewardMinor:6825}]);
 assert.equal(q.payable,false);
});
test("largest remainder gives exact kobo sum and deterministic lexical ties for 100 vs 10",()=>{
 const split=allocatePool(150001,[{alias:"bbbb0001",qualifying:10},{alias:"aaaa0001",qualifying:100}]);
 assert.deepEqual(split,[{alias:"aaaa0001",qualifying:100,rewardMinor:136365},{alias:"bbbb0001",qualifying:10,rewardMinor:13636}]);
 assert.deepEqual(allocatePool(1,[{alias:"bbbb0001",qualifying:1},{alias:"aaaa0001",qualifying:1}]),[
  {alias:"aaaa0001",qualifying:1,rewardMinor:1},{alias:"bbbb0001",qualifying:1,rewardMinor:0}]);
 assert.throws(()=>allocatePool(1,[{alias:"aaaa0001",qualifying:2},{alias:"aaaa0001",qualifying:1}]),/Invalid/);
});
test("individual qualification is not an aggregated count; revoked/missing proof cannot earn",()=>{
 const orders=[makeOrder("order-1","a1","one",{votes:6}),makeOrder("order-2","a2","two",{votes:6}),makeOrder("order-3","b1","three")];
 const q=quote(orders);
 assert.equal(q.totals.qualifiedEntrants,1);
 assert.equal(q.allocations[0].alias,"bbbb0001");
 const noProof=quote(orders,makeInput(orders),people.slice(0,2));
 assert.equal(noProof.status,"no_eligible");assert.equal(noProof.allocations.length,0);
});
test("zero or negative surplus never produces a reward",()=>{
 const input=makeInput(baseOrders);input.reserveMinor=138500;
 const zero=quote(baseOrders,input);assert.equal(zero.totals.surplusMinor,0);assert.equal(zero.status,"no_surplus");assert.equal(zero.totals.poolMinor,0);
 input.reserveMinor++;
 const neg=quote(baseOrders,input);assert.equal(neg.totals.surplusMinor,-1);assert.equal(neg.allocations.length,0);
});
test("no partial reconciliation, spoofed finance, held votes or unverifiable time can allocate",()=>{
 let input=makeInput(baseOrders);input.orders.pop();assert.equal(quote(baseOrders,input).status,"review");
 input=makeInput(baseOrders);input.orders[0].grossMinor++;assert.equal(quote(baseOrders,input).status,"review");
 input=makeInput(baseOrders);input.orders[0].supporterReview="suspicious";assert.equal(quote(baseOrders,input).status,"review");
 input=makeInput(baseOrders);input.orders[0].supporterReview="unverified";assert.equal(quote(baseOrders,input).allocations.length,0);
 input=makeInput(baseOrders);input.orders[0].feeEvidence=input.prizeEvidence;assert.throws(()=>quote(baseOrders,input),/unique/);
 input=makeInput(baseOrders);input.orders.push(input.orders[0]);assert.throws(()=>quote(baseOrders,input),/duplicated/);
 for(const overrides of [{buyer:"one"},{buyer:"agent-a"},{provider_paid_ms:null},{paid_ms:close},{state:"review"},{state:"pending"},{state:"created"}]){
  const orders=[{...baseOrders[0],...overrides},...baseOrders.slice(1)];
  const q=quote(orders);assert.equal(q.status,"review");assert.equal(q.allocations.length,0);
 }
});
test("policy must have a single explicit owner-approved published threshold and prize",()=>{
 assert.equal(publishedRewardPolicy(rules),true);
 assert.equal(publishedRewardPolicy({content:rules.content+"\nAgent recruitment qualification: 11 individually qualifying on-time paid votes per verified recruited entrant."}),false);
 let input=makeInput(baseOrders);input.threshold=11;assert.throws(()=>quote(baseOrders,input),/published/);
 input=makeInput(baseOrders);input.ownerReviewed=false;assert.throws(()=>quote(baseOrders,input),/owner review/);
 input=makeInput(baseOrders);input.prizeMinor=20000;assert.throws(()=>quote(baseOrders,input),/published/);
});
function fixture(t){
 const sql=new DatabaseSync(":memory:"), main=new DatabaseSync(":memory:"); t.after(()=>{sql.close();main.close()});
 for(const name of ["crown-build-wave-live.sql","crown-agent-measurement.sql","crown-agent-surplus-review.sql"])
 sql.exec(readFileSync(new URL("../database/staged/"+name,import.meta.url),"utf8"));
 main.exec(`CREATE TABLE members(id TEXT PRIMARY KEY,status TEXT,adult_assurance_status TEXT);
 CREATE TABLE referral_credit_members(member_id TEXT PRIMARY KEY,agent_id TEXT,created_at TEXT);
 CREATE TABLE approved_agents(agent_id TEXT PRIMARY KEY,state TEXT);
 CREATE VIEW website_verified_credit_agents AS SELECT agent_id FROM approved_agents WHERE state='active';
 CREATE TABLE agent_signup_provenance(member_id TEXT PRIMARY KEY,agent_id TEXT,captured_at TEXT,source TEXT,consent_version INTEGER);
 CREATE TABLE agent_onboarding_aliases(agent_id TEXT PRIMARY KEY,alias TEXT);
 INSERT INTO members VALUES('entrant','active','passed');
 INSERT INTO referral_credit_members VALUES('entrant','agent-a','2026-12-29 12:00:00');
 INSERT INTO approved_agents VALUES('agent-a','active');
 INSERT INTO agent_signup_provenance VALUES('entrant','agent-a','2026-12-29 12:00:00','verified_email_signup',1);
 INSERT INTO agent_onboarding_aliases VALUES('agent-a','aaaa0001');`);
 const content=rules.content, actualDigest=createHash("sha256").update(content).digest("hex");
 const env={CROWN_AGENT_SURPLUS_SCHEMA:"ready",CROWN_AGENT_SURPLUS_REVIEW:"approved",WEBSITE_AGENT_WORKSPACE_ENABLED:"true",
 AGENT_SIGNUP_PROVENANCE_SCHEMA:"ready",AGENT_SIGNUP_PROVENANCE:"approved",CROWN_BW_AGENT_MEASUREMENT_SCHEMA:"ready",
 CROWN_BW_AGENT_MEASUREMENT:"approved",CROWN_BW_PROVIDER:"paystack",CROWN_BW_ACCOUNT:"account-1",
 CROWN_BW_MERCHANT:"merchant-1",CROWN_BW_CALLBACK:"fixture-key-012345678901234567890",CROWN_BW_RULES_SHA256:actualDigest,
 CROWN_BUILD_WAVE_DB:binding(sql),DB:binding(main)};
 sql.prepare("INSERT INTO crown_rounds VALUES(?,?,?,1)").run("round",open,close);
 sql.prepare("INSERT INTO crown_live_rules VALUES(?,?,?,?,?,?)").run("round",content,actualDigest,open,close,open-1000);
 sql.prepare("INSERT INTO crown_entries VALUES('round','a1','entrant','Fixture','fixture.jpg',?,?,NULL)").run(open,open);
 sql.prepare("INSERT INTO crown_agent_measurement_consents VALUES('round','a1',?)").run(open+10000);
 sql.prepare(`INSERT INTO crown_live_orders(reference,buyer,round_id,slug,votes,amount_minor,created_ms,paid_ms,opens_ms,closes_ms,
 email_hash,rules_digest,provider,account,merchant,state,provider_paid_ms,provider_verified_ms)
 VALUES('order-1','different-buyer','round','a1',10,50000,?,?,?,?,?,?,'paystack','account-1','merchant-1','success',?,?)`)
 .run(open,close-1000,open,close,"a".repeat(64),actualDigest,close-1000,now);
 const origin="https://emorva.afrinethub.com.ng";
 const load=()=>loadRewardReview({env,origin,roundId:"round",now});
 const consent=(optedIn,at=open+20000,provided=actualDigest)=>setRewardConsent({db:env.CROWN_BUILD_WAVE_DB,env,round,
 rules:{content,digest:actualDigest},memberId:"entrant",optedIn,now:at,rulesDigest:provided});
 return {sql,main,env,actualDigest,origin,load,consent};
}
test("separate purpose consent, audited private snapshots, and revocation do not modify public tally",async t=>{
 const f=fixture(t);assert.equal(rewardReviewEnabled({}),false);
 assert.equal((await f.load()).eligible.length,0);
 await assert.rejects(f.consent(true,open+20000,"wrong"),/published/);
 await assert.rejects(f.consent(true,now),/published/);
 await f.consent(true);assert.equal(await ownRewardConsent(f.env.CROWN_BUILD_WAVE_DB,"round","entrant"),true);
 const source=await f.load();assert.equal(source.eligible.length,1);
 const input={...makeInput(source.orders),rulesDigest:f.actualDigest,sourceDigest:source.sourceDigest};
 const saved=await saveRewardReview({env:f.env,origin:f.origin,founderId:"founder",input,now});
 assert.equal(saved.status,"provisional");assert.equal(saved.payable,false);
 const replay=await saveRewardReview({env:f.env,origin:f.origin,founderId:"founder",input,now});
 assert.equal(replay.id,saved.id);
 assert.equal(f.sql.prepare("SELECT count(*) n FROM crown_agent_surplus_reviews").get().n,1);
 const record=f.sql.prepare("SELECT * FROM crown_agent_surplus_reviews").get();
 assert.equal(record.founder_id,"founder");assert.equal(record.result,"provisional");
 assert.doesNotMatch(record.inputs_json,/different-buyer|entrant/);
 assert.doesNotMatch(record.result_json,/"agentId"|fixture.jpg/);
 assert.throws(()=>f.sql.prepare("UPDATE crown_agent_surplus_reviews SET result='no_surplus'").run(),/immutable/);
 await f.consent(false,now);
 assert.equal((await f.load()).eligible.length,0);
 await assert.rejects(saveRewardReview({env:f.env,origin:f.origin,founderId:"founder",input,now}),/changed/);
 assert.equal(f.sql.prepare("SELECT votes FROM crown_live_results").get().votes,10);
 assert.equal(f.sql.prepare("SELECT count(*) n FROM crown_live_orders").get().n,1);
});
test("route defaults off and public or bearer management requests cannot reach private reward data",async t=>{
 const f=fixture(t);const url=f.origin+"/api/crown-agent-surplus?round=round";
 assert.equal((await onRequestGet({env:{},request:new Request(url)})).status,404);
 assert.equal((await onRequestGet({env:f.env,request:new Request(url,{headers:{authorization:"Bearer test"}})})).status,403);
 assert.equal((await onRequestPost({env:f.env,request:new Request(url,{method:"POST",headers:{authorization:"Bearer test"},body:"{}"})})).status,403);
});

test("1,000 complete reviewed orders and independently qualified entrants reconcile; 1,001 fail closed",()=>{
 const orders=Array.from({length:1000},(_,i)=>makeOrder("order-"+i,"entry-"+i,"member-"+i));
 const entrants=orders.map((o,i)=>({slug:o.slug,agentId:"agent-"+i,alias:i.toString(16).padStart(8,"0")}));
 const plan=quote(orders,makeInput(orders),entrants);
 assert.equal(plan.status,"provisional");assert.equal(plan.payable,false);
 assert.equal(plan.totals.qualifiedEntrants,1000);assert.equal(plan.allocations.length,1000);
 assert.equal(plan.allocations.reduce((n,x)=>n+x.rewardMinor,0),plan.totals.poolMinor);
 const excess=[...orders,makeOrder("order-excess","a1","member-excess")];
 assert.throws(()=>quote(excess,makeInput(excess),entrants),/No partial/);
});
