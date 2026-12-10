import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
test("staged website-only credit spending keeps exact one-time consent and balance",()=>{
 const d=new DatabaseSync(":memory:");
 try{
  for(const file of ["schema.sql","staged/agent-credit-ledger.sql","staged/web-credit-spending.sql"])
    d.exec(readFileSync(new URL("../database/"+file,import.meta.url),"utf8"));
  for(const user of ["founder","agent","payer","recipient"])d.prepare("INSERT INTO members(id,status,adult_assurance_status) VALUES (?,'active','passed')").run(user);
  d.exec("INSERT INTO staged_founder_roles(member_id) VALUES ('founder')");
  d.exec("INSERT INTO referral_credit_agents(agent_id,referral_code) VALUES ('agent','aaaaaaaaaaaaaaaaaaaa'); INSERT INTO referral_credit_members(member_id,agent_id) VALUES ('payer','agent'); INSERT INTO referral_credit_lots(id,agent_id,founder_id,receipt_reference,received_kobo,issued_units) VALUES('lot','agent','founder','receipt',1500000,30000); INSERT INTO referral_credit_allocations(id,lot_id,agent_id,recipient_id,sale_reference,units) VALUES('allocation','lot','agent','payer','sale',8000)");
  for(const id of ["one","two","three","four"])d.prepare("INSERT INTO introduction_requests(id,requester_id,recipient_id,intent_id,state,requester_approved_at,recipient_approved_at,expires_at) VALUES (?,'payer','recipient','fwb','both_accepted',datetime('now'),datetime('now'),datetime('now','+1 hour'))").run(id);
  const quote=d.prepare("INSERT INTO staged_web_connection_quotes VALUES(?,?, 'payer',5000,datetime('now','+10 minutes'))");
  for(const id of ["one","two","three"])quote.run("q-"+id,id);
  const spend=d.prepare("INSERT INTO staged_web_connection_spends(id,quote_id,connection_id,payer_id,units) VALUES(?,?,?,?,?)");
  assert.throws(()=>spend.run("noquote","none","four","payer",5000),/invalid web quote/);
  assert.throws(()=>spend.run("foreign","q-one","one","recipient",5000),/invalid web quote/);
  assert.throws(()=>spend.run("changed","q-one","one","payer",1),/invalid web quote/);
  d.exec("UPDATE introduction_requests SET state='cancelled' WHERE id='three'");
  assert.throws(()=>spend.run("cancelled","q-three","three","payer",5000),/consent/);
  spend.run("ok","q-one","one","payer",5000);
  assert.throws(()=>spend.run("retry","q-one","one","payer",5000),/UNIQUE|insufficient/);
  assert.throws(()=>spend.run("overdrawn","q-two","two","payer",5000),/insufficient/);
  assert.equal(d.prepare("SELECT SUM(units) AS total FROM staged_web_connection_spends").get().total,5000);
  assert.equal(d.prepare("SELECT COUNT(*) AS n FROM contact_permissions").get().n,0);
 }finally{d.close();}
});
