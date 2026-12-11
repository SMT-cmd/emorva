import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {onRequestPost as checkout} from "../functions/api/website-checkout.js";
import {onRequestGet as receipt} from "../functions/api/connection-receipt.js";
import {issueHandoff,redeemHandoff,webCookie} from "../functions/_lib/telegram-web-session.js";
import {boot,prepare,valid,person} from "./helpers/website-fixture.js";
import {createWebsitePaidFlow} from "../functions/_lib/website-paid-flow.js";
import {createWebCreditRecovery,websiteBalanceSql} from "../functions/_lib/web-credit-recovery.js";
import {agentWorkspaceSql} from "../functions/_lib/agent-workspace.js";

const finder=person("ada"),peer=person("tunde"),finance=person("finance");
async function setup(t,{first=6500,second=5000,enabled=true}={}){
 const ctx=boot();
 t.after(()=>ctx.raw.close());
 Object.assign(ctx.env,{WEBSITE_TWO_PAYER_CHECKOUT_ENABLED:enabled?"true":"false",
  MEMBER_BLOCKING_GUARDS_REQUIRED:"true",WEBSITE_CREDIT_REVERSALS_ENABLED:"true",OPERATIONS_ROLES_ENABLED:"true"});
 const flow=createWebsitePaidFlow(ctx.env);
 await prepare(ctx.raw,flow);
 const {referral_code:referral}=ctx.raw.prepare("SELECT referral_code FROM referral_credit_agents WHERE agent_id='agent'").get();
 ctx.raw.prepare(agentWorkspaceSql.chooseAgent).run("tunde",referral);
 const credit=ctx.raw.prepare("INSERT INTO referral_credit_allocations(id,lot_id,agent_id,recipient_id,sale_reference,units) VALUES (?,'lot','agent',?,?,?)");
 let creditSeq=0;
 const fund=(member,units)=>{if(units){const id="TEST-ALLOC-"+(++creditSeq);credit.run(id,member.memberId,id,units);}};
 fund(finder,first);
 fund(peer,second);
 const {id}=await flow.request(finder,{recipientId:peer.memberId,intent:"fwb"});
 await flow.decide(peer,id,"accept");
 const recovery=createWebCreditRecovery(ctx.env);
 const balances=()=>[finder,peer].map(({memberId})=>ctx.raw.prepare(websiteBalanceSql).get(memberId).balance);
 return {...ctx,flow,recovery,id,fund,balances};
}
const settle=(flow,id,who,quote)=>flow.settle(who,{connectionId:id,quoteId:quote.quoteId});

test("each payer sees only their amount and the same atomic settlement",async t=>{
 const {id,raw,flow,recovery,balances,env}=await setup(t);
 assert.equal((await flow.inbox(peer))[0].checkoutMode,"two_payer");
 await assert.rejects(flow.quote(person("outsider"),id),valid(404));
 assert.deepEqual(await recovery.status(peer,id),{state:"not_charged",receipt:null});
 const target=await flow.quote(peer,id);
 assert.equal(target.role,"available_member");
 assert.equal(target.units,4000);
 assert.equal(target.balance,5000);
 assert.equal(target.confirmed,false);
 assert.equal(target.peerConfirmed,false);
 const request=await flow.quote(finder,id);
 assert.equal(request.role,"finder");
 assert.equal(request.units,5000);
 assert.equal(request.balance,6500);
 await assert.rejects(settle(flow,id,finder,target),valid(409));
 await flow.contactConsent(finder,id,"+12025550104");
 await flow.contactConsent(peer,id,"+12025550103");
 assert.deepEqual(await flow.getContact(finder,id),{contact:null});
 assert.deepEqual(await settle(flow,id,peer,target),{state:"awaiting_peer",replayed:false});
 assert.deepEqual(await settle(flow,id,peer,target),{state:"awaiting_peer",replayed:true});
 assert.deepEqual(balances(),[6500,5000]);
 assert.equal((await flow.quote(peer,id)).quoteId,target.quoteId);
 const pending=await flow.quote(finder,id);
 assert.equal(pending.peerConfirmed,true);
 assert.equal(pending.confirmed,false);
 const result=await settle(flow,id,finder,pending);
 assert.equal(result.state,"completed");
 assert.equal(result.receipt.units,5000);
 assert.deepEqual(balances(),[1500,1000]);
 const peerStatus=await recovery.status(peer,id);
 assert.equal(peerStatus.state,"charged");
 assert.equal(peerStatus.receipt.units,4000);
 assert.notEqual(peerStatus.receipt.id,result.receipt.id);
 for(const who of [finder,peer])assert.deepEqual(Object.keys((await recovery.status(who,id)).receipt).sort(),["chargedAt","id","units"]);
 assert.deepEqual((await recovery.history(peer)).items,[peerStatus]);
 assert.deepEqual(await flow.getContact(finder,id),{contact:"+12025550103"});
 assert.equal(raw.prepare("SELECT COUNT(*) n FROM staged_web_connection_spends").get().n,1);
 assert.equal(raw.prepare("SELECT COUNT(*) n FROM staged_website_joint_peer_spends").get().n,1);
 assert.equal((await settle(flow,id,peer,target)).receipt.id,peerStatus.receipt.id);
 env.WEBSITE_TWO_PAYER_CHECKOUT_ENABLED="false";
 assert.deepEqual(await recovery.status(peer,id),peerStatus);
 assert.equal((await settle(flow,id,peer,target)).state,"completed");
 const [item]=await recovery.reviewQueue(finance,peerStatus.receipt.id);
 assert.equal(item.spendId,result.receipt.id);
 assert.equal(item.pairedSpendId,peerStatus.receipt.id);
 assert.equal(item.pairedUnits,4000);
 const reversed=await recovery.reverse(finance,{spendId:peerStatus.receipt.id,caseRef:"TWO-PAYER-CASE",reason:"verified_error"});
 assert.equal(reversed.reversal.units,5000);
 assert.equal(reversed.reversal.pairedUnits,4000);
 assert.deepEqual(balances(),[6500,5000]);
 assert.equal((await recovery.status(finder,id)).state,"credits_restored");
 assert.equal((await recovery.status(peer,id)).state,"credits_restored");
 assert.equal((await recovery.reverse(finance,{spendId:result.receipt.id,caseRef:"TWO-PAYER-CASE",reason:"verified_error"})).replayed,true);
 assert.deepEqual(await flow.getContact(peer,id),{contact:null});
 assert.deepEqual(await recovery.exceptions(finance),[]);
});
test("shortfall and a forced failure in the recipient ledger roll back the whole debit",async t=>{
 const {id,raw,flow,balances,fund,recovery}=await setup(t,{second:3000});
 const a=await flow.quote(finder,id), b=await flow.quote(peer,id);
 assert.equal(b.shortfall,1000);
 assert.equal((await settle(flow,id,finder,a)).state,"awaiting_peer");
 await assert.rejects(settle(flow,id,peer,b),valid(402));
 assert.deepEqual(balances(),[6500,3000]);
 fund(peer,1000);
 raw.exec("CREATE TRIGGER fail_peer BEFORE INSERT ON staged_website_joint_peer_spends BEGIN SELECT RAISE(ABORT,'recipient storage failure'); END");
 await assert.rejects(settle(flow,id,peer,b),/recipient storage failure/);
 assert.deepEqual(balances(),[6500,4000]);
 assert.deepEqual(await recovery.status(peer,id),{state:"not_charged",receipt:null});
 assert.equal(raw.prepare("SELECT COUNT(*) n FROM staged_website_joint_consents").get().n,1);
 raw.exec("DROP TRIGGER fail_peer");
 assert.equal((await settle(flow,id,peer,b)).state,"completed");
 assert.deepEqual(balances(),[1500,0]);
});
test("the second payer cannot spend alone via SQL; expiry, withdrawal and blocks cannot pull a debit",async t=>{
 const {id,raw,flow,balances}=await setup(t);
 const q=await flow.quote(finder,id);
 const other=await flow.quote(peer,id);
 assert.equal((await settle(flow,id,finder,q)).state,"awaiting_peer");
 assert.throws(()=>raw.prepare("INSERT INTO staged_web_connection_spends(id,quote_id,connection_id,payer_id,units) VALUES('forced',?,?,'ada',5000)").run(q.quoteId,id),/invalid joint checkout consent/);
 raw.prepare("UPDATE staged_web_connection_quotes SET expires_at='2000-01-01' WHERE id=?").run(q.quoteId);
 assert.equal((await settle(flow,id,peer,other)).state,"awaiting_peer");
 assert.deepEqual(balances(),[6500,5000]);
 assert.equal((await flow.quote(finder,id)).peerConfirmed,true);
 raw.exec("INSERT INTO member_blocks(blocker_id,blocked_id) VALUES ('ada','tunde')");
 raw.exec("DELETE FROM member_blocks WHERE blocker_id='ada' AND blocked_id='tunde'");
 await assert.rejects(settle(flow,id,peer,other),valid(409));
 await assert.rejects(flow.quote(finder,id),valid(409));
 assert.deepEqual(balances(),[6500,5000]);
});
test("price freezes at initial quote and deactivation prevents the pending second confirmation",async t=>{
 const {id,flow,env,raw,balances}=await setup(t);
 const q=await flow.quote(finder,id);
 assert.equal((await settle(flow,id,finder,q)).state,"awaiting_peer");
 env.WEBSITE_CONNECTION_PRICES={fwb:9000};
 const target=await flow.quote(peer,id);
 assert.equal(target.units,4000);
 env.WEBSITE_TWO_PAYER_CHECKOUT_ENABLED="false";
 await assert.rejects(settle(flow,id,peer,target),valid(404));
 env.WEBSITE_TWO_PAYER_CHECKOUT_ENABLED="true";
 raw.exec("UPDATE members SET adult_assurance_status='failed' WHERE id='ada'");
 await assert.rejects(settle(flow,id,peer,target),valid(409));
 assert.deepEqual(balances(),[6500,5000]);
});

test("two signed website sessions can confirm concurrently; authenticated receipts stay separate",async t=>{
 const {id,raw,env,flow,balances}=await setup(t);
 raw.exec(readFileSync(new URL("../database/staged/telegram-web-session.sql",import.meta.url),"utf8"));
 raw.exec("UPDATE members SET telegram_user_id='10102' WHERE id='ada'");
 Object.assign(env,{TELEGRAM_WEB_SIGNIN_ENABLED:"true",TELEGRAM_BOT_TOKEN:"synthetic",
   WEBSITE_CHECKOUT_ENABLED:"true",WEBSITE_CREDIT_RECEIPTS_ENABLED:"true",TELEGRAM_MEMBER_NOTIFICATIONS_ENABLED:"true"});
 await flow.optInNotifications(finder,true);
 const sent=[];
 t.mock.method(globalThis,"fetch",async (url,options)=>{
  assert.equal(new URL(url).origin,"https://api.telegram.org");
  sent.push(JSON.parse(options.body));
  return Response.json({ok:true});
 });
 // SQLite binding fixture uses one connection. D1 serializes writes itself.
 const originalBatch=env.DB.batch.bind(env.DB);
 let tail=Promise.resolve();
 env.DB.batch=(statements)=>{
  const next=tail.then(()=>originalBatch(statements));
  tail=next.catch(()=>{});
  return next;
 };
 async function signIn(tg){
  const {code,pin}=await issueHandoff(env,tg);
  return webCookie(await redeemHandoff(env,code,pin)).split(";")[0];
 }
 const [a,b]=[await signIn("10102"),await signIn("10101")];
 const origin="https://example.test";
 const post=(cookie,body)=>checkout({env,request:new Request(origin+"/api/website-checkout",{method:"POST",
  headers:{Cookie:cookie,Origin:origin,"content-type":"application/json"},body:JSON.stringify({connectionId:id,...body})})});
 const read=cookie=>receipt({env,request:new Request(origin+"/api/connection-receipt?id="+id,{headers:{Cookie:cookie}})});
 const [qa,qb]=await Promise.all([post(a,{action:"quote"}),post(b,{action:"quote"})]).then(x=>Promise.all(x.map(y=>y.json())));
 assert.equal((await post(a,{action:"settle",quoteId:qa.quoteId,confirmed:false})).status,400);
 assert.equal((await post(a,{action:"settle",quoteId:qb.quoteId,confirmed:true})).status,409);
 const pay=(cookie,q)=>post(cookie,{action:"settle",quoteId:q.quoteId,confirmed:true});
 const responses=await Promise.all([pay(a,qa),pay(b,qb),pay(b,qb)]);
 assert.deepEqual(responses.map(r=>r.status),[200,200,200]);
 assert.ok((await Promise.all(responses.map(r=>r.json()))).some(r=>r.state==="completed"&&!r.replayed));
 const [finderStatus,peerStatus]=await Promise.all([read(a),read(b)]).then(x=>Promise.all(x.map(y=>y.json())));
 assert.equal(finderStatus.state,"charged");
 assert.equal(peerStatus.state,"charged");
 assert.equal(finderStatus.receipt.units,5000);
 assert.equal(peerStatus.receipt.units,4000);
 assert.notEqual(finderStatus.receipt.id,peerStatus.receipt.id);
 assert.deepEqual(balances(),[1500,1000]);
 assert.deepEqual(sent.map(x=>String(x.chat_id)).sort(),["10101","10102"]);
 assert.ok(sent.every(x=>x.text==="You have an update on an Emorva connection. Open your requests on Emorva."));
 assert.equal(raw.prepare("SELECT count(*) n FROM staged_web_connection_spends").get().n,1);
 assert.equal(raw.prepare("SELECT count(*) n FROM staged_website_joint_peer_spends").get().n,1);
});
