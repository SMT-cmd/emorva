import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import {onRequestPost as checkout} from "../functions/api/website-checkout.js";
import {issueHandoff,redeemHandoff,webCookie} from "../functions/_lib/telegram-web-session.js";
import {createWebsitePaidFlow} from "../functions/_lib/website-paid-flow.js";
import {agentWorkspaceSql,makeAgentReferral} from "../functions/_lib/agent-workspace.js";
import {websiteBalanceSql} from "../functions/_lib/web-credit-recovery.js";
import {boot,person,prepare} from "./helpers/website-fixture.js";

const origin="https://isolated.example.test";
const checkoutPath="/api/website-checkout";
const apply=(raw,name)=>raw.exec(readFileSync(new URL("../database/staged/"+name+".sql",import.meta.url),"utf8"));
async function fixture({joint=false}={}){
 const {raw,env:base}=boot();
 for(const n of ["telegram-web-session","profile-media-moderation","website-topups"])apply(raw,n);
 const env={...base,TELEGRAM_WEB_SIGNIN_ENABLED:"true",TELEGRAM_BOT_TOKEN:"synthetic-only",
  WEBSITE_CHECKOUT_ENABLED:"true",WEBSITE_CREDIT_RECEIPTS_ENABLED:"true",MEMBER_BLOCKING_GUARDS_REQUIRED:"true",
  ...(joint?{WEBSITE_TWO_PAYER_CHECKOUT_ENABLED:"true"}:{})};
 const flow=createWebsitePaidFlow(env);
 await prepare(raw,flow);
 raw.prepare("INSERT INTO members(id,status,adult_assurance_status) VALUES('other-agent','active','passed')").run();
 raw.prepare(agentWorkspaceSql.apply).run("Second community","other-agent");
 const ref=makeAgentReferral();
 raw.prepare(agentWorkspaceSql.approve).run(ref,"founder","other-agent","founder");
 raw.prepare("INSERT INTO referral_credit_members(member_id,agent_id) VALUES('tunde','agent')").run();
 raw.exec("INSERT INTO referral_credit_allocations(id,lot_id,agent_id,recipient_id,sale_reference,units) VALUES ('alloc-a','lot','agent','ada','TEST-SALE-A',6500),('alloc-b','lot','agent','tunde','TEST-SALE-B',6500)");
 const cookies={};
 for(const [member,id] of Object.entries({ada:"10102",tunde:"10101",outsider:"10104"})){
  raw.prepare("UPDATE members SET telegram_user_id=? WHERE id=?").run(id,member);
  const {code,pin}=await issueHandoff(env,id);
  cookies[member]=webCookie(await redeemHandoff(env,code,pin)).split(";")[0];
 }
 const match=await flow.request(person("ada"),{recipientId:"tunde",intent:"fwb"});
 await flow.decide(person("tunde"),match.id,"accept");
 const assign=agent=>raw.prepare("INSERT INTO referral_credit_members(member_id,agent_id) VALUES('tunde',?) ON CONFLICT(member_id) DO UPDATE SET agent_id=excluded.agent_id").run(agent);
 const call=(member,action,args={},flags={EMORVA_CROSS_AGENT_SECURE_ONLY:"true"})=>checkout({
  env:{...env,...flags},request:new Request(origin+checkoutPath,{method:"POST",
   headers:{Origin:origin,"Content-Type":"application/json",...(member?{Cookie:cookies[member]}:{})},
   body:JSON.stringify({action,connectionId:match.id,...args})})});
 return {raw,env,flow,call,id:match.id,assign};
}
test("options authenticate and expose only authoritative scope; rollout off is legacy",async()=>{
 const {raw,call,assign}=await fixture();
 try{
  assert.equal((await call(null,"payment_options")).status,401);
  assert.equal((await call("outsider","payment_options")).status,404);
  assert.deepEqual(await (await call("ada","payment_options",{requesterAgentId:"agent",recipientAgentId:"agent"},{})).json(),{scope:"legacy"});
  raw.prepare("DELETE FROM referral_credit_members WHERE member_id='tunde'").run();
  assert.deepEqual(await (await call("ada","payment_options")).json(),{scope:"unavailable"});
  const unknown=await call("ada","quote");
  assert.equal(unknown.status,409);
  assert.equal((await unknown.json()).code,"agent_payment_scope_unavailable");
  assign("other-agent");
  assert.deepEqual(await (await call("ada","payment_options",{fakeAgent:"agent"})).json(),{scope:"cross_agent"});
  assert.deepEqual(await (await call("tunde","payment_options")).json(),{scope:"cross_agent"});
  const cross=await call("ada","quote");
  assert.equal(cross.status,409);
  assert.equal((await cross.json()).code,"secure_payment_required");
  raw.exec("UPDATE members SET status='suspended' WHERE id='other-agent'");
  assert.deepEqual(await (await call("ada","payment_options")).json(),{scope:"unavailable"});
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM staged_web_connection_quotes").get().n,0);
  assert.equal(raw.prepare(websiteBalanceSql).get("ada").balance,6500);
 }finally{raw.close();}
});
test("agent change between a valid quote and settlement blocks credit; same agent still charges exactly once and receipt replay survives reassignment",async()=>{
 const {raw,call,assign}=await fixture();
 try{
  assign("agent");
  assert.deepEqual(await (await call("ada","payment_options")).json(),{scope:"same_agent"});
  const q=await (await call("ada","quote")).json();
  assign("other-agent");
  const rejected=await call("ada","settle",{quoteId:q.quoteId,confirmed:true});
  assert.equal((await rejected.json()).code,"secure_payment_required");
  assert.equal(raw.prepare(websiteBalanceSql).get("ada").balance,6500);
  assert.equal(raw.prepare("SELECT count(*) AS n FROM staged_web_connection_spends").get().n,0);
  assign("agent");
  const accepted=await (await call("ada","settle",{quoteId:q.quoteId,confirmed:true})).json();
  assert.equal(accepted.state,"completed");assert.equal(accepted.replayed,false);
  assign("other-agent");
  const replay=await (await call("ada","settle",{quoteId:q.quoteId,confirmed:true})).json();
  assert.equal(replay.replayed,true);assert.equal(replay.receipt.id,accepted.receipt.id);
  assert.equal(raw.prepare(websiteBalanceSql).get("ada").balance,1500);
 }finally{raw.close();}
});
test("SQL mutation rechecks authoritative assignments after the application read",async()=>{
 const {raw,env,id,assign,call}=await fixture();
 try{
  assign("agent");
  const q=await (await call("ada","quote")).json();
  const base=env.DB.batch.bind(env.DB);
  env.DB.batch=async statements=>{
   assign("other-agent"); // Simulate reassignment between preflight and atomic write.
   return base(statements);
  };
  const direct=createWebsitePaidFlow({...env,EMORVA_CROSS_AGENT_SECURE_ONLY:"true"});
  await assert.rejects(direct.settle(person("ada"),{connectionId:id,quoteId:q.quoteId}),
    e=>e.code==="secure_payment_required");
  assert.equal(raw.prepare(websiteBalanceSql).get("ada").balance,6500);
  assert.equal(raw.prepare("SELECT count(*) AS n FROM staged_web_connection_spends").get().n,0);
 }finally{raw.close();}
});
test("joint legacy receipts replay after enable but an active cross-agent joint cannot debit either member",async()=>{
 const a=await fixture({joint:true});
 try{
  a.assign("agent");
  const both=await Promise.all([a.call("ada","quote"),a.call("tunde","quote")]);
  const [q,p]=await Promise.all(both.map(r=>r.json()));
  assert.equal((await (await a.call("ada","settle",{quoteId:q.quoteId,confirmed:true})).json()).state,"awaiting_peer");
  a.assign("other-agent");
  const rejected=await a.call("tunde","settle",{quoteId:p.quoteId,confirmed:true});
  assert.equal((await rejected.json()).code,"secure_payment_required");
  assert.equal(a.raw.prepare(websiteBalanceSql).get("ada").balance,6500);
  assert.equal(a.raw.prepare(websiteBalanceSql).get("tunde").balance,6500);
  // Original policy can still settle old joint arrangements before enabling payment scope.
  assert.equal((await (await a.call("tunde","settle",{quoteId:p.quoteId,confirmed:true},{})).json()).state,"completed");
  assert.equal((await (await a.call("tunde","settle",{quoteId:p.quoteId,confirmed:true})).json()).replayed,true);
  assert.equal(a.raw.prepare("SELECT count(*) AS n FROM staged_web_connection_spends").get().n,1);
  assert.equal(a.raw.prepare("SELECT count(*) AS n FROM staged_website_joint_peer_spends").get().n,1);
 }finally{a.raw.close();}
});


test("strict mode newly created request is requester-only, without rewriting earlier joint records",async()=>{
 const a=await fixture({joint:true});
 try{
  assert.equal(a.raw.prepare("SELECT count(*) n FROM staged_website_joint_checkout").get().n,1);
  await a.flow.decide(person("ada"),a.id,"cancel");
  a.assign("other-agent");
  const strict=createWebsitePaidFlow({...a.env,EMORVA_CROSS_AGENT_SECURE_ONLY:"true"});
  const fresh=await strict.request(person("ada"),{recipientId:"tunde",intent:"fwb"});
  assert.notEqual(fresh.id,a.id);
  assert.equal(a.raw.prepare("SELECT count(*) n FROM staged_website_joint_checkout WHERE connection_id=?").get(fresh.id).n,0);
  assert.equal(a.raw.prepare("SELECT count(*) n FROM staged_website_joint_checkout WHERE connection_id=?").get(a.id).n,1);
  await strict.decide(person("tunde"),fresh.id,"accept");
  assert.deepEqual(await strict.paymentOptions(person("ada"),fresh.id),{scope:"cross_agent"});
  await assert.rejects(strict.quote(person("ada"),fresh.id),e=>e.code==="secure_payment_required");
 }finally{a.raw.close();}
});

test("inactive connections never disclose scope in options, quote, or settlement",async()=>{
 const cases=[
  ["declined",f=>f.raw.prepare("UPDATE introduction_requests SET state='declined' WHERE id=?").run(f.id)],
  ["expired",f=>f.raw.prepare("UPDATE introduction_requests SET expires_at=datetime('now','-1 day') WHERE id=?").run(f.id)],
  ["unapproved",f=>f.raw.prepare("UPDATE introduction_requests SET recipient_approved_at=NULL WHERE id=?").run(f.id)],
  ["blocked",f=>f.raw.exec("INSERT INTO member_blocks(blocker_id,blocked_id) VALUES ('tunde','ada')")],
 ];
 for(const joint of [false,true])for(const [name,close] of cases){
  const f=await fixture({joint});
  try{
   const member=joint?"tunde":"ada";
   const {quoteId}=await (await f.call(member,"quote")).json();
   assert.ok(quoteId);
   close(f);
   f.assign("other-agent");
   const cross=await rejected();
   f.raw.exec("DELETE FROM referral_credit_members WHERE member_id='tunde'");
   assert.deepEqual(await rejected(),cross,`${name}; joint=${joint}`);
   assert.equal(f.raw.prepare(websiteBalanceSql).get(member).balance,6500);
   assert.equal(f.raw.prepare("SELECT count(*) AS n FROM staged_web_connection_spends").get().n,0);
   async function rejected(){
    const opts=await f.call(member,"payment_options");
    assert.deepEqual(await opts.json(),{scope:"unavailable"});
    const result=[];
    for(const [action,args] of [["quote",{}],["settle",{quoteId,confirmed:true}],["settle",{quoteId:"unknown-quote",confirmed:true}]]){
     const response=await f.call(member,action,args);
     assert.equal(response.status,409);
     const body=await response.json();
     assert.deepEqual(body,{error:"The quote or connection is no longer payable."});
     result.push(body);
    }
    return result;
   }
  }finally{f.raw.close();}
 }
});
