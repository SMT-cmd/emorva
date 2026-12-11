import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {createProofAgeService} from './proofage-adapter.mjs';

const a='49c80785-b600-45a3-a8e5-b2d6fa599ee2';
const b='b225e391-4a3a-40a8-b4a4-e547eb3502c4';
const workspace='ec08244c-3ef5-4c75-a1b9-d4b010597b89';
const verification='03f88dd9-0f9e-4c69-8d9c-0fd625f41f49';
const cfg={id:workspace, mode:'live', flow_type:'age',
  age_mode:'document_verification',age_threshold:18,verification_type:'documents_and_liveness',
  webhook_include_document_data:false,allow_expired_documents:false};
const now=1000, expiresAt=2200, callbackUrl='https://emorva.afrinethub.com.ng/app?view=profile&age-check=return#age-verification';

function harness(t, options={}){
  const sqlite=new DatabaseSync(':memory:');
  t.after(()=>sqlite.close());
  sqlite.exec(readFileSync(new URL('./proofage-adapter.sql',import.meta.url),'utf8'));
  const db={prepare(sql){const stmt=sqlite.prepare(sql); return {bind(...params){
    return {first:async()=>stmt.get(...params),run:async()=>stmt.run(...params)};
  }};}};
  const creates=[];
  const client={workspace:()=>({get:async()=>options.workspace??cfg}),
    verifications(id){
      return id?{
        get:async()=>options.statusResponse??{id:verification,external_id:a,status:'approved'},
        estimation:async()=>options.evidence??{verification_id:verification,age_threshold:{minimum:18,passed:true},gender:null},
      }:{
        create:async(obj,settings)=>{
          creates.push({obj,settings});
          if(options.providerError) throw options.providerError;
          return {id:verification,external_id:a,url:'https://idv.proofage.net/q/FakeLink01'};
        },
      };
    },
  };
  const service=createProofAgeService({client,db,workspaceId:workspace,callbackUrl,
    expectedMode:'live',verifiedPrivateConfig:true,verifiedNoPaymentMethod:true,maxReservations:1,
    wallClock:()=>now,...options.service});
  const fetch=(route,attemptId=a,ex=expiresAt)=>service.fetch(new Request(`https://age-assurance.internal/${route}`,{
    method:'POST',body:JSON.stringify({attemptId,expiresAt:ex,minimumAge:18})}));
  return {fetch, creates, sqlite};
}

test('retries reserve once and return only a same-attempt hosted URL',async t=>{
  const {fetch,creates,sqlite}=harness(t);
  assert.deepEqual(await (await fetch('begin')).json(),{attemptId:a,url:'https://idv.proofage.net/q/FakeLink01'});
  assert.equal((await fetch('begin')).status,200);
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM proofage_reservations').get().n,1);
  assert.deepEqual(creates[0],{obj:{external_id:a,callback_url:callbackUrl},settings:{idempotencyKey:a}});
  assert.deepEqual(creates[1],creates[0]);
  assert.equal((await fetch('begin',b)).status,429);
  assert.equal(creates.length,2);
});
test('a live same-attempt signed result with explicit over-18 proof settles',async t=>{
  const {fetch}=harness(t);
  assert.equal((await fetch('begin')).status,200);
  assert.deepEqual(await (await fetch('check')).json(),{attemptId:a,decision:'passed',ageAtLeast18:true});
});
test('pending review is not approval and a lower or absent proof fails closed',async t=>{
  const pending=harness(t,{statusResponse:{id:verification,external_id:a,status:'review'}});
  await pending.fetch('begin');
  assert.deepEqual(await (await pending.fetch('check')).json(),{attemptId:a,decision:'pending'});
  const improper=harness(t,{evidence:{verification_id:verification,age_threshold:{minimum:17,passed:true},gender:null}});
  await improper.fetch('begin');
  assert.equal((await improper.fetch('check')).status,503);
});
test('payment-method-required closes the free route and missing privacy confirmation sends no session',async t=>{
  const capped=harness(t,{providerError:{statusCode:402,code:'PAYMENT_METHOD_REQUIRED'}});
  assert.equal((await capped.fetch('begin')).status,429);
  const off=harness(t,{service:{verifiedPrivateConfig:false}});
  assert.equal((await off.fetch('begin')).status,503);
  assert.equal(off.creates.length,0);
});
test('approved test-workspace checks never return a usable age pass',async t=>{
  const {fetch}=harness(t,{workspace:{...cfg,mode:'test'},service:{expectedMode:'test',verifiedNoPaymentMethod:false}});
  assert.equal((await fetch('begin')).status,200);
  assert.deepEqual(await (await fetch('check')).json(),{attemptId:a,decision:'pending'});
});

test('authenticated results distinguish missing, pending, and explicit negative threshold evidence',async t=>{
  for (const [evidence,expectedStatus,decision] of [
    [{verification_id:verification,age_threshold:{minimum:18,passed:null},gender:null},200,'pending'],
    [{verification_id:verification,age_threshold:{minimum:18,passed:false},gender:null},200,'failed'],
    [{verification_id:verification,age_threshold:{minimum:18},gender:null},503,undefined],
    [{verification_id:b,age_threshold:{minimum:18,passed:true},gender:null},503,undefined],
  ]){
    const fixture=harness(t,{evidence}); await fixture.fetch('begin');
    const response=await fixture.fetch('check');
    assert.equal(response.status,expectedStatus);
    assert.equal((await response.json()).decision,decision);
  }
});

test('a return must reach the actual Emorva result page and the mode must be explicit',async t=>{
  for (const service of [
    {callbackUrl:'https://emorva.afrinethub.com.ng/app/account'},
    {callbackUrl:'https://emorva.afrinethub.com.ng/app?age-check=return&age-check=return'},
    {callbackUrl:'https://emorva.afrinethub.com.ng/app'},
    {expectedMode:undefined},
  ]){
    const fixture=harness(t,{service});
    assert.equal((await fixture.fetch('begin')).status,503);
    assert.equal(fixture.creates.length,0);
  }
});
