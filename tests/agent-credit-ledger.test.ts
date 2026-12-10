import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
test("founder-issued agent stock stays separate from money, is linked, and cannot be oversold",()=>{
 const db=new DatabaseSync(":memory:");
 try{
  for(const f of ["schema.sql","staged/agent-credit-ledger.sql"])
   db.exec(readFileSync(new URL("../database/"+f,import.meta.url),"utf8"));
  const member=db.prepare("INSERT INTO members(id) VALUES (?)");
  for(const id of ["founder","agent-a","agent-b","member-a","member-b"])member.run(id);
  db.exec("INSERT INTO staged_founder_roles(member_id) VALUES ('founder')");
  db.exec("INSERT INTO referral_credit_agents(agent_id,referral_code) VALUES ('agent-a','aaaaaaaaaaaaaaaaaaaa'),('agent-b','bbbbbbbbbbbbbbbbbbbb')");
  db.exec("INSERT INTO referral_credit_members(member_id,agent_id) VALUES ('member-a','agent-a'),('member-b','agent-b')");
  db.exec("INSERT INTO referral_credit_lots(id,agent_id,founder_id,receipt_reference,received_kobo,issued_units) VALUES ('lot-a','agent-a','founder','receipt-1',1500000,30000)");
  assert.throws(()=>db.exec("INSERT INTO referral_credit_lots(id,agent_id,founder_id,receipt_reference,received_kobo,issued_units) VALUES ('retry','agent-a','founder','receipt-1',1500000,30000)"),/UNIQUE/);
  const sale=db.prepare("INSERT INTO referral_credit_allocations(id,lot_id,agent_id,recipient_id,sale_reference,units) VALUES (?,'lot-a',?,?,?,?)");
  sale.run("sale-1","agent-a","member-a","payment-1",5000);
  assert.throws(()=>sale.run("sale-replay","agent-a","member-a","payment-1",5000),/UNIQUE/);
  assert.throws(()=>sale.run("sale-2","agent-a","member-a","payment-2",25001),/insufficient stock/);
  assert.throws(()=>sale.run("sale-3","agent-a","member-b","payment-3",5),/not linked/);
  assert.throws(()=>sale.run("sale-4","agent-b","member-b","payment-4",5),/invalid lot/);
  db.exec("UPDATE referral_credit_agents SET state='suspended' WHERE agent_id='agent-a'");
  assert.throws(()=>sale.run("sale-5","agent-a","member-a","payment-5",5),/inactive agent/);
  assert.throws(()=>db.exec("UPDATE referral_credit_allocations SET units=2"),/append-only/);
  assert.equal(db.prepare("SELECT SUM(units) AS total FROM referral_credit_allocations").get().total,5000);
 }finally{db.close();}
});
