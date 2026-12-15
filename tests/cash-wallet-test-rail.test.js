import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {makeCashWalletTestRail} from '../functions/_lib/cash-wallet-test-rail.js';

const now = 1_797_000_000_000;
const setup = (t, override={}) => {
  const sqlite = new DatabaseSync(':memory:');
  t.after(()=>sqlite.close());
  sqlite.exec(readFileSync(new URL('./fixtures/cash-wallet-test.sql',import.meta.url),'utf8'));
  let next = 0;
  const db = {
    prepare(sql) {
      return { bind(...args) {
        const stmt = sqlite.prepare(sql);
        return {first:()=>stmt.get(...args),run:()=>({meta:{changes:Number(stmt.run(...args).changes)}})};
      }};
    }
  };
  const rail = makeCashWalletTestRail({
    db, runMode:'isolated-test', merchantScope:'emorva-test-merchant',
    referenceFactory:()=>`wf-test-synthetic0000${++next}abc`,
    verifyEvent:event=>event?.validated === true ? event.provider : null, ...override
  });
  return {
    db, rail, sqlite,
    balance:()=>sqlite.prepare('SELECT coalesce(sum(cash_pending_kobo),0) AS n FROM wallet_cash_test_pending').get().n,
    count:()=>sqlite.prepare('SELECT count(*) AS n FROM wallet_cash_test_receipt').get().n
  };
};
async function example(f,tx='provider-test-1',customerCode='CUS-test-A') {
  const q = await f.rail.quote({memberId:'member-A',customerCode,isAssuredActive:true},500000,now);
  return {
    reference:q.reference, transactionId:tx, customerCode, amountKobo:q.amountKobo,
    merchantScope:'emorva-test-merchant', domain:'test', currency:'NGN', kind:'success', paidMs:now+1000
  };
}
const accept = (f,provider)=>f.rail.accept({validated:true,provider});
test('off by default and never accepts live configuration', () => {
  assert.throws(()=>makeCashWalletTestRail({}), /disabled/);
  assert.throws(()=>makeCashWalletTestRail({runMode:'live',merchantScope:'test',db:{prepare(){}},referenceFactory(){},verifyEvent(){}}), /disabled/);
});
test('checks eligibility and disallows noninteger, negative, or unsafe values', async t=>{
  const f=setup(t);
  const ok={memberId:'member-A',customerCode:'CUS-test-A',isAssuredActive:true};
  for (const x of [0,-1,0.5,NaN,Infinity,Number.MAX_SAFE_INTEGER]) {
    await assert.rejects(f.rail.quote(ok,x,now),/Invalid/);
  }
  await assert.rejects(f.rail.quote({...ok,isAssuredActive:false},500000,now),/Invalid/);
});
test('concurrent duplicate completion gives one immutable pending receipt', async t=>{
  const f=setup(t),p=await example(f);
  const out=await Promise.all([accept(f,p),accept(f,p),accept(f,p)]);
  assert.equal(out.filter(x=>x.state==='recorded_pending').length,1);
  assert.equal(out.filter(x=>x.state==='already_recorded').length,2);
  assert.equal(f.count(),1);assert.equal(f.balance(),500000);
  assert.throws(()=>f.sqlite.prepare('UPDATE wallet_cash_test_quote SET amount_kobo=9').run(),/immutable/);
  assert.throws(()=>f.sqlite.prepare('UPDATE wallet_cash_test_receipt SET paid_ms=9').run(),/immutable/);
});
test('rejects invalid provider provenance, changed amount/customer, stale quote and fake events', async t=>{
  const f=setup(t),p=await example(f);
  for (const variant of [
    {amountKobo:499999},{currency:'USD'},{customerCode:'CUS-test-X'},{domain:'live'},
    {merchantScope:'getmyresult'},{paidMs:now-1},{paidMs:now+900001},{kind:'pending'},
    {transactionId:'bad/id'}
  ]) assert.equal((await accept(f,{...p,...variant})).state,'rejected');
  assert.equal((await f.rail.accept({validated:false,provider:p})).state,'rejected');
  assert.equal(f.count(),0);assert.equal(f.balance(),0);
});
test('rejects a provider transaction reused on another quote or a changed provider transaction', async t=>{
  const f=setup(t),p=await example(f),b=await example(f);
  assert.equal((await accept(f,p)).state,'recorded_pending');
  assert.equal((await accept(f,b)).state,'rejected');
  assert.equal((await accept(f,{...p,transactionId:'changed'})).state,'rejected');
  assert.equal(f.count(),1);
});
test('full verified reversal removes pending amount, preserves receipt, and prevents replay', async t=>{
  const f=setup(t),p=await example(f);
  await accept(f,p);
  const refund={...p,kind:'refund',eventIdentity:'refund-1',isFullReversal:true};
  assert.equal((await accept(f,{...refund,transactionId:'unrelated'})).state,'rejected');
  assert.equal((await accept(f,{...refund,isFullReversal:false})).state,'review');
  assert.equal(f.balance(),500000);
  assert.equal((await accept(f,refund)).state,'held');
  assert.equal((await accept(f,p)).state,'held');
  assert.equal(f.count(),1);assert.equal(f.balance(),0);
});
test('a confirmed chargeback delivered before success prevents booking', async t=>{
  const f=setup(t),p=await example(f);
  assert.equal((await accept(f,{...p,kind:'chargeback',eventIdentity:'cb-1',isFullReversal:true})).state,'held');
  assert.equal((await accept(f,p)).state,'held');
  assert.equal(f.count(),0);assert.equal(f.balance(),0);
});
