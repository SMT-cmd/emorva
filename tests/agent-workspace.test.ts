import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {agentWorkspaceSql,makeAgentReferral} from "../functions/_lib/agent-workspace.js";
test("founder approval issues agent referrals, supports founder-as-agent, and preserves member choice",()=>{
 const db=new DatabaseSync(":memory:");
 try{
  for(const file of ["schema.sql","staged/agent-credit-ledger.sql","staged/agent-applications.sql"])db.exec(readFileSync(new URL("../database/"+file,import.meta.url),"utf8"));
  for(const id of ["founder","agent","member","visitor"])db.prepare("INSERT INTO members(id) VALUES(?)").run(id);
  db.exec("INSERT INTO staged_founder_roles(member_id) VALUES('founder')");
  const apply=db.prepare(agentWorkspaceSql.apply),approve=db.prepare(agentWorkspaceSql.approve),choose=db.prepare(agentWorkspaceSql.chooseAgent);
  const a=makeAgentReferral(), f=makeAgentReferral();
  assert.notEqual(a,f);
  assert.equal(apply.run("Ada’s group","agent").changes,1);
  assert.equal(approve.run(a,"agent","agent","agent").changes,0);
  assert.equal(db.prepare(agentWorkspaceSql.directory).all().length,0);
  assert.equal(approve.run(a,"founder","agent","founder").changes,1);
  assert.equal(apply.run("Emorva founder","founder").changes,1);
  assert.equal(approve.run(f,"founder","founder","founder").changes,1);
  const issue=db.prepare("INSERT INTO referral_credit_lots(id,agent_id,founder_id,receipt_reference,received_kobo,issued_units) VALUES(?,?,?,?,?,?)");
  assert.throws(()=>issue.run("notfounder","founder","agent","bad",1500000,30000),/founder approval/);
  assert.equal(issue.run("founder-stock","founder","founder","internal-1",0,30000).changes,1);
  assert.equal(issue.run("agent-stock","agent","founder","receipt-1",1500000,30000).changes,1);
  assert.equal(choose.run("member",a).changes,1);
  assert.equal(choose.run("member",f).changes,0);
  assert.equal(choose.run("visitor",f).changes,1);
  db.exec("UPDATE referral_credit_agents SET state='suspended' WHERE agent_id='agent'");
  assert.deepEqual(db.prepare(agentWorkspaceSql.directory).all().map(x=>x.display_name),["Emorva founder"]);
 }finally{db.close();}
});
