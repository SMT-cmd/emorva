import test from 'node:test';
import assert from 'node:assert/strict';
import {observeAgentStockTestEvidence as observe} from '../functions/_lib/agent-stock-paystack-test-evidence.js';
import {quotePaystackLocalFee} from '../functions/_lib/paystack-ngn-fee.js';
function fixture(auto=true){
 const now=Date.parse('2026-12-15T13:00:00Z');
 const feeConfig={currency:'NGN',channel:'bank_transfer',policy:'paystack_ngn_local_v1',
  collectionMode:auto?'provider_auto':'app_markup',dashboardPassFees:auto};
 const binding={enabled:true,mode:'test',project:'emorva-paystack-sandbox',merchantId:'43210',
  reviewRef:'fixture-review',credentialFingerprint:'a'.repeat(64),feeConfig};
 const quote={merchantId:binding.merchantId,mode:'test',purpose:'agent_stock',reference:'stk-test-ABCDEFGHIJKLMNOP',
  customerCode:'CUS_synthetic1234',baseKobo:1000000,openedMs:now-60000,expiresMs:now+50000};
 const fee=quotePaystackLocalFee(quote.baseKobo,feeConfig);
 const capture={id:1701,reference:quote.reference,domain:'test',status:'success',currency:'NGN',channel:'bank_transfer',
  amount:fee.totalKobo,fees:fee.processingFeeKobo,requested_amount:fee.initializeKobo,
  paid_at:'2026-12-15T12:59:59.000Z',split:{},subaccount:{},customer:{customer_code:quote.customerCode,email:'fixture@example.test'}};
 const authenticated={proof:'authenticated_raw_test_event',merchantId:binding.merchantId,mode:'test',
  event:{event:'charge.success',data:structuredClone(capture)}};
 const verified={proof:'independent_test_verify',merchantId:binding.merchantId,mode:'test',
  credentialFingerprint:binding.credentialFingerprint,data:structuredClone(capture)};
 return {binding,quote,authenticated,verified,clock:()=>now};
}
test('same scoped synthetic stock capture exposes exact 50,000-unit preview without authorizing issuance',()=>{
 for(const auto of [true,false]){
  const until=fixture(auto);
  const out=observe(until);
  assert.equal(out.status,'test_company_capture_observed');
  assert.equal(out.principalKobo,1_000_000);assert.equal(out.stockUnitsPreview,50_000);
  assert.equal(out.grossKobo-out.feeKobo,1_000_000);
  assert.equal(out.mayIssueStock,false);assert.equal(out.settlementProven,false);
  assert.doesNotMatch(JSON.stringify(out),/customer|email|fixture@example.test/i);
 }
});
test('closed by default; scopes cannot be crossed or live evidence reused',()=>{
 assert.equal(observe().reason,'merchant_binding');
 for(const modify of [
  x=>x.binding.mode='live',x=>x.binding.project='getmyresult',x=>x.quote.merchantId='99999',
  x=>x.quote.purpose='member_topup',x=>x.quote.baseKobo=2000000,x=>x.authenticated.mode='live',
  x=>x.authenticated.proof='member_assertion',x=>x.verified.proof=x.authenticated.proof,
  x=>x.verified.credentialFingerprint='b'.repeat(64),x=>x.verified.merchantId='99999',
 ]){
  const x=fixture();modify(x);
  assert.equal(observe(x).status,'fixture_review');assert.equal(observe(x).mayIssueStock,false);
 }
});
test('capture, proof, expiry, split and provider fee fields fail closed on mismatch',()=>{
 for(const modify of [
  x=>x.authenticated.event.event='charge.dispute.create',x=>x.authenticated.event.data.id=1702,
  x=>x.verified.data.customer.customer_code='CUS_somebodyelse',x=>x.verified.data.status='pending',
  x=>x.verified.data.domain='live',x=>x.verified.data.reference='stk-test-ZYXWVUTSRQPONMLK',
  x=>x.verified.data.paid_at='2026-12-15T13:00:30Z',x=>x.quote.openedMs=x.clock(),
  x=>x.authenticated.event.data.split={shares:[]},x=>x.verified.data.split_code='SPL_hidden',
  x=>delete x.verified.data.split,x=>x.verified.data.subaccount={id:1},
  x=>x.verified.data.fees++,x=>x.verified.data.requested_amount++,x=>x.verified.data.amount--,
 ]){
  const x=fixture();modify(x);assert.equal(observe(x).status,'fixture_review');
 }
});
