import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {createAgentStockPurchaseTestRail as create} from "../functions/_lib/agent-stock-purchase-test-rail.js";
import {NGN_LOCAL_FEE_POLICY} from "../functions/_lib/paystack-ngn-fee.js";

const fixture=new URL("./fixtures/agent-stock-purchase-test.sql",import.meta.url);
const dir=process.env.EMORVA_EXACT_SOURCE;
if(!dir)throw new Error("Set EMORVA_EXACT_SOURCE to the reviewed exact base/combined source directory");
const read=file=>readFileSync(dir+"/"+file,"utf8");
const selectView=(sql,name)=>sql.match(new RegExp("CREATE VIEW IF NOT EXISTS "+name+" AS[\\s\\S]*?;"))[0];
const nativeStock=read("database/staged/website-topups.sql");
const fixtureClock=1_797_592_000_000;
const foo={memberId:"agent",customerCode:"CUS_A"}, founder={memberId:"founder"}, other={memberId:"other",customerCode:"CUS_B"};
async function harness(options={}) {
 const sql=new DatabaseSync(":memory:");
 sql.exec("PRAGMA foreign_keys=ON");
 sql.exec(read("database/schema.sql"));
 sql.exec(read("database/staged/agent-credit-ledger.sql"));
 sql.exec(read("database/staged/agent-applications.sql"));
 sql.exec(`INSERT INTO members(id,status) VALUES('founder','active'),('agent','active'),('other','active'),('pending','active');
    INSERT INTO staged_founder_roles VALUES('founder','existing');
    INSERT INTO staged_agent_applications(member_id,display_name) VALUES('agent','Active'),('other','Other'),('pending','Pending');
    UPDATE staged_agent_applications SET state='approved',decided_by='founder',decided_at='existing',referral_code='stock-agent-fixture-aa' WHERE member_id='agent';
    UPDATE staged_agent_applications SET state='approved',decided_by='founder',decided_at='existing',referral_code='stock-agent-fixture-bb' WHERE member_id='other';
    INSERT INTO referral_credit_lots(id,agent_id,founder_id,receipt_reference,received_kobo,issued_units)
    VALUES('prior','agent','founder','prior-old-rate',1500000,30000);`);
 sql.exec(selectView(nativeStock,"website_verified_credit_agents"));sql.exec(selectView(nativeStock,"website_agent_lot_stock"));
 if(!options.omitFixture) sql.exec(readFileSync(fixture,"utf8"));
 const db={prepare(query){const s=sql.prepare(query);return {bind(...args){return {
   async first(){return s.get(...args)??null},async run(){return {meta:s.run(...args)}}};}};}};
 let serial=0, now=fixtureClock, lookups=0;
 const receipts=new Map(), signed=new WeakSet();
 const config={db,mode:"isolated-synthetic-stock-v1",enabled:true,merchant:"test_company",founder:"founder",
  clock:()=>now,referenceFactory:()=>"stk-test-agent-credit-"+String(++serial).padStart(8,"0"),
  feeConfig:{policy:NGN_LOCAL_FEE_POLICY,currency:"NGN",channel:"bank_transfer",
    collectionMode:options.auto?"provider_auto":"app_markup",dashboardPassFees:options.auto===true},
  authenticate:async input=>signed.has(input)?input:null,
  lookup:async input=>{lookups++;assert.equal(input.merchant,"test_company");assert.equal(input.domain,"test");return receipts.get(input.reference);}};
 const proof=(q,overrides={})=>({reference:q.reference,purpose:"agent_stock",merchant:"test_company",domain:"test",
  id:10,currency:"NGN",channel:"bank_transfer",amount:q.pricing.totalKobo,fees:q.pricing.processingFeeKobo,
  requested_amount:q.pricing.initializeKobo,customerCode:"CUS_A",status:"success",paidMs:fixtureClock,...overrides});
 const sign=e=>{signed.add(e);return e};
 return {sql,config,stock:async()=>create(config),receipts,proof,sign,setNow:t=>now=t,lookups:()=>lookups,
  available:id=>sql.prepare("SELECT SUM(available) n FROM website_agent_lot_stock WHERE agent_id=?").get(id).n,
  old:()=>({...sql.prepare("SELECT received_kobo,issued_units FROM referral_credit_lots WHERE id='prior'").get()})};
}

test("test scope default OFF, mode/pin fail closed and the marker is required",async()=>{
 const h=await harness();
 await assert.rejects(create({...h.config,enabled:undefined}),/unavailable/);
 await assert.rejects(create({...h.config,mode:"live"}),/unavailable/);
 const no=await harness({omitFixture:true});
 await assert.rejects(no.stock(),/agent_stock_test_scope/);
});

test("exact minimum purchase credits immediate native inventory once, separately paid fees and prior lot preserved",async()=>{
 const h=await harness(),s=await h.stock();
 for(const x of [999999,0,1000000.25,1000001,20000001])await assert.rejects(s.quote(foo,x),/unavailable/);
 await assert.rejects(s.quote({memberId:"pending",customerCode:"CUS_PENDING"},1_000_000),/unavailable/);
 const q=await s.quote(foo,1_000_000);
 assert.equal(q.units,50_000);assert.equal(q.pricing.totalKobo,1_025_381);assert.equal(q.pricing.processingFeeKobo,25_381);
 assert.equal(q.pricing.initializeKobo,q.pricing.totalKobo);assert.equal(h.available("agent"),30_000);
 const p=h.proof(q);h.receipts.set(q.reference,p);
 assert.deepEqual(await s.accept(p),{state:"rejected"});assert.equal(h.lookups(),0);
 const concurrent=await Promise.all(Array.from({length:6},()=>s.accept(h.sign({...p}))));
 assert.equal(concurrent.filter(result=>result.state==="recorded").length,1);
 assert.equal(concurrent.filter(result=>result.state==="already_recorded").length,5);
 assert.equal(h.available("agent"),80_000);
 assert.deepEqual(h.old(),{received_kobo:1500000,issued_units:30000});
 assert.deepEqual({...h.sql.prepare("SELECT received_kobo,issued_units FROM referral_credit_lots WHERE id=?").get(q.reference)},
  {received_kobo:1000000,issued_units:50000});
 assert.throws(()=>h.sql.exec("UPDATE agent_stock_test_quote SET units=1"),/immutable/);
 assert.throws(()=>h.sql.exec("DELETE FROM agent_stock_test_receipt"),/immutable/);
});

test("verification rejects forged or missing evidence, amount/fee/mode/customer/merchant/purpose/time and wrong reference",async()=>{
 const h=await harness({auto:true}),s=await h.stock(),q=await s.quote(foo,1_000_000),p=h.proof(q);
 assert.equal(q.pricing.initializeKobo,1_000_000);
 const signed=h.sign(p);
 assert.deepEqual(await s.accept(signed),{state:"rejected"});
 for(const o of [{status:"pending"},{domain:"live"},{currency:"USD"},{channel:"card"},{customerCode:"CUS_B"},
 {merchant:"other_merchant"},{purpose:"wallet"},{reference:"other"},{id:11},{amount:1_000_000},
 {fees:p.fees-1},{requested_amount:q.pricing.totalKobo},{paidMs:q.expiresMs+1},{paidMs:fixtureClock-1},
 {paidMs:fixtureClock+1}]) {
  h.receipts.set(q.reference,{...p,...o});assert.deepEqual(await s.accept(signed),{state:"rejected"},JSON.stringify(o));
 }
 h.receipts.set(q.reference,p);
 assert.deepEqual(await s.accept(h.sign({...p,fees:0})),{state:"rejected"});
 assert.equal(h.available("agent"),30_000);
 h.setNow(q.expiresMs+1000);
 assert.equal((await s.accept(signed)).state,"recorded","in-window payment still settles after provider delay");
});

test("cross-agent transaction replay, re-quoted merchant transaction, and inactive agent do not issue",async()=>{
 const h=await harness(),s=await h.stock();
 const a=await s.quote(foo,1_000_000),b=await s.quote(other,1_000_000),c=await s.quote(other,2_000_000);
 for(const [q,cust,tx] of [[a,"CUS_A",10],[b,"CUS_B",10],[c,"CUS_B",11]]){
  const p=h.proof(q,{customerCode:cust,id:tx});h.sign(p);h.receipts.set(q.reference,p);
 }
 assert.equal((await s.accept(h.receipts.get(a.reference))).state,"recorded");
 assert.equal((await s.accept(h.receipts.get(b.reference))).state,"rejected");
 h.sql.exec("UPDATE referral_credit_agents SET state='suspended' WHERE agent_id='other'");
 assert.equal((await s.accept(h.receipts.get(c.reference))).state,"rejected");
 assert.equal(h.available("other"),null);
});

test("Founder manual evidence shares replay protection and immutable audited quote; no self-serve spoof or arbitrary reference",async()=>{
 const h=await harness(),s=await h.stock();
 await assert.rejects(s.quote(other,1_000_000,foo),/unavailable/);
 const q=await s.quote(founder,2_000_000,foo),p=h.proof(q,{id:42});
 assert.equal((await s.confirmManual(foo,q.reference)).state,"rejected");
 assert.equal((await s.confirmManual(founder,"made-up")).state,"rejected");
 assert.equal((await s.confirmManual(founder,q.reference)).state,"rejected");
 h.receipts.set(q.reference,p);
 assert.equal((await s.accept(h.sign(p))).state,"rejected");
 assert.equal((await s.confirmManual(founder,q.reference)).state,"recorded");
 assert.equal((await s.confirmManual(founder,q.reference)).state,"already_recorded");
 assert.equal(h.available("agent"),130_000);
 const audit=h.sql.prepare("SELECT actor_id,tx_id,proof_kind FROM agent_stock_test_receipt").get();
 assert.deepEqual({...audit},{actor_id:"founder",tx_id:42,proof_kind:"test_founder_lookup"});
});

test("a native lot collision aborts and rolls back the corresponding receipt",async()=>{
 const h=await harness(),s=await h.stock(),q=await s.quote(foo,1_000_000),p=h.proof(q);
 h.receipts.set(q.reference,p);
 h.sql.prepare("INSERT INTO referral_credit_lots(id,agent_id,founder_id,receipt_reference,received_kobo,issued_units) VALUES(?,?,?,?,?,?)")
  .run(q.reference,"agent","founder","different-existing-reference",1000000,42);
 await assert.rejects(s.accept(h.sign(p)),/UNIQUE/);
 assert.equal(h.sql.prepare("SELECT COUNT(*) n FROM agent_stock_test_receipt").get().n,0);
 assert.equal(h.available("agent"),30042);
});
