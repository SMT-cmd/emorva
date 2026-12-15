import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {makeCashWalletSpendTest} from '../functions/_lib/cash-wallet-spend-test.js';
const merchant='emorva-test-fixture';
function fixture(t){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 const read=f=>readFileSync(new URL(f,import.meta.url),'utf8');
 const stage=read('./pages-migrations.test.js').split('const stagedReview = [')[1].split('];')[0];
 for (const f of ['schema.sql','0002_member_features.sql',...Array.from(stage.matchAll(/"([^"]+\.sql)"/g),m=>m[1])])
  db.exec(read('../database/'+f));
 for (const f of ['direct-payment-draft','direct-payment-context','cash-wallet-test','cash-wallet-spend-test'])
  db.exec(read('./fixtures/'+f+'.sql'));
 const run=(s,...args)=>db.prepare(s).run(...args);
 const get=(s,...args)=>db.prepare(s).get(...args);
 const all=(s,...args)=>db.prepare(s).all(...args);
 for(const [i,id] of ['m1','same-peer','wide-peer','agent-a','agent-b','founder'].entries())
  run("INSERT INTO members(id,telegram_user_id,status,adult_assurance_status) VALUES(?,?,'active','passed')",id,String(1000+i));
 run("INSERT INTO staged_founder_roles(member_id) VALUES('founder')");
 for(const [i,agent] of ['agent-a','agent-b'].entries()){
  run("INSERT INTO staged_agent_applications(member_id,display_name) VALUES(?,?)",agent,agent);
  run("UPDATE staged_agent_applications SET state='approved',referral_code=?,decided_at=datetime('now'),decided_by='founder' WHERE member_id=?",'abcdefghijklmnopq12'+i,agent);
  run('INSERT INTO emorva_direct_test_agent_destinations VALUES(?,?,?,?,1)',agent,merchant,'ACCT_mock'+i,'rev'+i);
 }
 for(const [member,agent] of [['m1','agent-a'],['same-peer','agent-a'],['wide-peer','agent-b']])
  run('INSERT INTO referral_credit_members(member_id,agent_id) VALUES(?,?)',member,agent);
 const now=Date.now();
 const connection=(id,peer='wide-peer',intent='friends')=>{
  run("INSERT INTO introduction_requests(id,requester_id,recipient_id,intent_id,state,requester_approved_at,recipient_approved_at,expires_at) VALUES(?,?,?,?,'pending_payment',datetime('now'),datetime('now'),?)",id,'m1',peer,intent,new Date(now+3600000).toISOString());
  run("INSERT INTO staged_website_connections(id) VALUES(?)",id);
  run("INSERT INTO emorva_direct_test_modes VALUES(?,'direct_cash_test_v1')",id);
 };
 let next=0;
 const mockDb={prepare:s=>({bind:(...a)=>({first:()=>get(s,...a),run:()=>({meta:{changes:Number(run(s,...a).changes)}})})})};
 const factory=options=>makeCashWalletSpendTest({db:mockDb,mode:'isolated-test',merchantScope:merchant,now:()=>now,newId:()=>String(++next),
  verifySettlement:input=>input?.verified===true?input.provider:null,...options});
 const rail=factory();
 const pending=(ref,amount)=>{
  const p={reference:ref,domain:'test',currency:'NGN',merchantScope:merchant,providerIdentity:'txn-'+ref,
   settlementIdentity:'settle-'+ref,principalKobo:amount,isReconciled:true};
  run('INSERT INTO wallet_cash_test_quote VALUES(?,?,?,?,?,?,?)',ref,'m1','CUS-test',merchant,amount,now-5000,now+10000);
  run('INSERT INTO wallet_cash_test_receipt VALUES(?,?,?,?)',ref,merchant,p.providerIdentity,now-2500);
  return p;
 };
 const settle=(p)=>rail.recognizeSettlement({verified:true,provider:p});
 const addCash=async(ref,amount)=>settle(pending(ref,amount));
 return {db,run,get,all,now,rail,factory,pending,settle,addCash,connection};
}
test('wallet spend gate is default-off and rejects non-Emorva or live configuration',t=>{
 const f=fixture(t);
 assert.throws(()=>f.factory({mode:'live'}),/disabled/);
 assert.throws(()=>f.factory({merchantScope:'getmyresult'}),/disabled/);
});
test('pending cash is not spendable; exact settled evidence once, then exact same-agent debit and payable',async t=>{
 const f=fixture(t);f.connection('local','same-peer');
 const q=await f.rail.quote('m1','local'),p=f.pending('top-up1',500000);
 assert.equal(q.totalKobo,500000);
 await assert.rejects(f.rail.spend('m1',q.quoteId),/unavailable/);
 await assert.rejects(f.settle({...p,principalKobo:500001}),/review/);
 await assert.rejects(f.settle({...p,merchantScope:'getmyresult'}),/Unverified/);
 await assert.rejects(f.rail.recognizeSettlement({verified:false,provider:p}),/Unverified/);
 assert.equal((await f.settle(p)).status,'recorded_test_only');
 assert.equal((await f.settle(p)).status,'replayed');
 await assert.rejects(f.rail.spend('same-peer',q.quoteId),/unavailable/);
 const states=await Promise.all([f.rail.spend('m1',q.quoteId),f.rail.spend('m1',q.quoteId)]);
 assert.deepEqual(states.map(x=>x.status).sort(),['recorded_test_only','replayed']);
 assert.deepEqual(f.all('SELECT debit_kobo,platform_kobo FROM wallet_spend_test_book').map(x=>({...x})),[{debit_kobo:500000,platform_kobo:100000}]);
 assert.deepEqual(f.all('SELECT agent_id,payable_kobo,state FROM wallet_spend_test_payable_status').map(x=>({...x})),[{agent_id:'agent-a',payable_kobo:400000,state:'recorded_not_paid'}]);
 assert.equal(f.get("SELECT state FROM introduction_requests WHERE id='local'").state,'completed');
 assert.throws(()=>f.run("UPDATE wallet_spend_test_receipt SET spent_ms=1"),/immutable/);
});
test('same-agent wallet is zero-sum, blocks excessive spends, and sends reversals to review',async t=>{
 const f=fixture(t);f.connection('local-a','same-peer');f.connection('next','same-peer');
 await f.addCash('localfund',500000);
 const a=await f.rail.quote('m1','local-a'),b=await f.rail.quote('m1','next');
 assert.equal(a.totalKobo,500000);
 const result=await Promise.allSettled([f.rail.spend('m1',a.quoteId),f.rail.spend('m1',b.quoteId)]);
 assert.equal(result.filter(x=>x.status==='fulfilled').length,1);
 assert.equal(f.get('SELECT sum(debit_kobo) AS n FROM wallet_spend_test_book').n,500000);
 assert.equal(f.get('SELECT sum(platform_kobo) AS n FROM wallet_spend_test_book').n,100000);
 assert.deepEqual(f.all('SELECT payable_kobo FROM wallet_spend_test_payable').map(x=>x.payable_kobo),[400000]);
 const reversal={domain:'test',currency:'NGN',merchantScope:merchant,kind:'refund',needsReview:true,
  reference:'localfund',providerIdentity:'txn-localfund',eventIdentity:'partial-refund-test'};
 await assert.rejects(f.rail.holdForReconciliation({verified:true,provider:{...reversal,providerIdentity:'wrong'}}),/review/);
 assert.equal((await f.rail.holdForReconciliation({verified:true,provider:reversal})).status,'funding_review');
 assert.equal((await f.rail.holdForReconciliation({verified:true,provider:reversal})).status,'funding_review');
 assert.deepEqual(f.all('SELECT state FROM wallet_spend_test_payable_status').map(x=>x.state),['funding_review']);
 await f.addCash('supplement',600000);
 const missed=result[0].status==='rejected'?a:b;
 await assert.rejects(f.rail.spend('m1',missed.quoteId),/unavailable/);
 assert.equal(f.get('SELECT count(*) n FROM wallet_spend_test_receipt').n,1);
});
test('consent, reviewed destinations, ordinary intent, and coexistence with unchosen credit/direct rails',async t=>{
 const f=fixture(t);await f.addCash('fund',2_000_000);
 for(const id of ['to-credit','to-direct','withdrawn','review-changed','wallet-first','other-safe'])f.connection(id,'same-peer');
 f.connection('ineligible','wide-peer','fwb');
 await assert.rejects(f.rail.quote('m1','ineligible'),/unavailable/);
 const credit=(id)=>f.run("INSERT INTO staged_web_connection_quotes(id,connection_id,payer_id,required_units,expires_at) VALUES(?,?,?,?,?)","cq-"+id,id,"m1",5000,new Date(f.now+60000).toISOString());
 const before=await f.rail.quote('m1','to-credit');credit('to-credit');
 await assert.rejects(f.rail.spend('m1',before.quoteId),/unavailable/);
 const lockQuote=(id)=>{
  const ref="EMORVA-TEST-"+id;
  const quote_json=JSON.stringify({expiresAt:f.now+60000,payerId:'m1',otherMemberId:'same-peer',
   recipients:[{agentId:'agent-a',subaccount:'ACCT_mock0',revision:f.get("SELECT revision FROM emorva_direct_test_agent_destinations WHERE agent_id='agent-a'").revision}]});
  f.run("INSERT INTO emorva_direct_test_quotes VALUES(?,?,?,?)",ref,id,merchant,quote_json);
  f.run("INSERT INTO emorva_direct_test_locks VALUES(?,?,?)",id,ref,f.now);
 };
 const direct=await f.rail.quote('m1','to-direct');lockQuote('to-direct');
 await assert.rejects(f.rail.spend('m1',direct.quoteId),/unavailable/);
 const withdrawn=await f.rail.quote('m1','withdrawn');
 f.run("UPDATE introduction_requests SET recipient_approved_at=NULL WHERE id='withdrawn'");
 await assert.rejects(f.rail.spend('m1',withdrawn.quoteId),/unavailable/);
 const changed=await f.rail.quote('m1','review-changed');
 f.run("UPDATE emorva_direct_test_agent_destinations SET revision='rev-updated' WHERE agent_id='agent-a'");
 await assert.rejects(f.rail.spend('m1',changed.quoteId),/unavailable/);
 const wallet=await f.rail.quote('m1','wallet-first');
 await f.rail.spend('m1',wallet.quoteId);
 assert.throws(()=>credit('wallet-first'),/wallet rail already used/);
 assert.throws(()=>lockQuote('wallet-first'),/another payment rail|wallet rail already used/);
 credit('other-safe');
});

test('wallet HTTP requires shared test DB, private host and owned quote; reapplies no debit after reload',async t=>{
 const f=fixture(t);
 const {createHash}=await import('node:crypto');
 const {onRequestPost}=await import('../functions/api/cash-wallet-spend-test.js');
 const origin='https://emorva-wallet-test-fixture.pages.dev',marker='test_only_marker_wallet_shared_x';
 const db={prepare:s=>({bind:(...a)=>({first:()=>f.get(s,...a),run:()=>({meta:{changes:Number(f.run(s,...a).changes)}})})})};
 const a='a'.repeat(64),b='b'.repeat(64);
 const expires=Math.floor(Date.now()/1000)+900;
 for(const [id,c] of [['m1',a],['wide-peer',b]])f.run('INSERT INTO email_web_sessions VALUES(?,?,?)',
  createHash('sha256').update(c).digest('hex'),id,expires);
 f.run('INSERT INTO wallet_spend_test_origin_marker VALUES(?,?,?)',merchant,origin,marker);
 const env={DB:db,WALLET_SPEND_SHARED_TEST_DB:db,EMORVA_WALLET_SPEND_TEST_ENABLED:'true',
  EMORVA_WALLET_SPEND_TEST_ENV:'isolated',EMORVA_WALLET_SPEND_TEST_ORIGIN:origin,
  EMORVA_WALLET_SPEND_TEST_MERCHANT:merchant,EMORVA_WALLET_SPEND_TEST_MARKER:marker,
  EMAIL_SIGNIN_ENABLED:'true',EMORVA_AUTH_URL:'https://syntheticwallet.supabase.co',
  EMORVA_AUTH_PUBLISHABLE_KEY:'sb_publishable_fixture'};
 const http=(action,extra={},options={})=>{
  const u=options.origin??origin;
  const headers={origin:options.cross?'https://bad.example.test':u,cookie:'__Host-emorva-email='+(options.member??a)};
  return onRequestPost({request:new Request(u+'/api/cash-wallet-spend-test',{method:'POST',headers,
   body:JSON.stringify({action,connectionId:'wallet-http',...extra})}),env:{...env,...options.env}});
 };
 const data=async promise=>await (await promise).json();
 f.connection('wallet-http','same-peer');f.connection('other-http','same-peer');f.connection('secure-only');
 const pending=f.pending('http-fund',600000);
 assert.equal((await http('capability',{}, {origin:'https://emorva.pages.dev'})).status,404);
 assert.equal((await http('capability',{}, {env:{EMORVA_WALLET_SPEND_TEST_ENABLED:'false'}})).status,404);
 assert.equal((await http('capability',{}, {env:{WALLET_SPEND_SHARED_TEST_DB:{...db}}})).status,404);
 assert.equal((await http('capability',{}, {env:{EMORVA_WALLET_SPEND_TEST_MARKER:marker+'bad'}})).status,404);
 assert.equal((await http('capability',{}, {cross:true})).status,403);
 assert.equal((await http('capability',{}, {member:''})).status,401);
 assert.equal((await data(http('capability'))).available,false);
 assert.equal((await http('quote')).status,409);
 await f.settle(pending);
 assert.equal((await data(http('capability'))).available,true);
 assert.equal((await data(http('capability',{connectionId:'secure-only'}))).available,false);
 assert.equal((await http('quote',{connectionId:'secure-only'})).status,409);
 const staleWide='ws-test-ABCDEFGHIJKLMNOP';
 f.run('INSERT INTO wallet_spend_test_quote VALUES(?,?,?,?,?,?,?,?,?,?,?)',staleWide,'secure-only','m1','wide-peer',
  merchant,'agent-a','agent-b','rev0','rev1',600000,f.now+60000);
 assert.equal((await http('spend',{connectionId:'secure-only',quoteId:staleWide,confirmed:true})).status,409);
 assert.equal((await data(http('status',{connectionId:'secure-only',quoteId:staleWide}))).status,'not_recorded');
 assert.equal((await data(http('capability',{}, {member:b}))).available,false);
 const q=await data(http('quote'));
 assert.equal(q.totalKobo,500000);
 assert.equal((await http('spend',{quoteId:q.quoteId,confirmed:true,amountKobo:1})).status,400);
 assert.equal((await http('spend',{quoteId:q.quoteId,confirmed:true,connectionId:'other-http'})).status,404);
 assert.equal((await http('spend',{quoteId:q.quoteId,confirmed:false})).status,400);
 assert.equal((await http('spend',{quoteId:q.quoteId,confirmed:true},{member:b})).status,404);
 assert.equal((await data(http('spend',{quoteId:q.quoteId,confirmed:true}))).status,'recorded_test_only');
 // A new request and capability read after reload are backed by D1 rows, not UI memory.
 assert.deepEqual(await data(http('capability')),{available:false,mode:'test',receiptStatus:'recorded_test_only'});
 assert.equal((await data(http('status',{quoteId:q.quoteId}))).status,'recorded_test_only');
 assert.equal((await data(http('spend',{quoteId:q.quoteId,confirmed:true}))).status,'replayed');
 assert.equal(f.get('SELECT count(*) n FROM wallet_spend_test_receipt').n,1);
 assert.equal(f.get('SELECT sum(payable_kobo) n FROM wallet_spend_test_payable').n,400000);
 assert.doesNotMatch(JSON.stringify(await data(http('status',{quoteId:q.quoteId}))),/contact|subaccount|agent_id/i);
});

test('wallet quote fails closed if audited agent assignments go from same-agent to cross-agent',async t=>{
 const f=fixture(t);await f.addCash('settled',700000);f.connection('changed-assignment','same-peer');
 const q=await f.rail.quote('m1','changed-assignment');
 f.run("UPDATE referral_credit_members SET agent_id='agent-b' WHERE member_id='same-peer'");
 await assert.rejects(f.rail.spend('m1',q.quoteId),/unavailable/);
 await assert.rejects(f.rail.quote('m1','changed-assignment'),/unavailable/);
 assert.equal(f.get('SELECT count(*) AS n FROM wallet_spend_test_receipt').n,0);
});
