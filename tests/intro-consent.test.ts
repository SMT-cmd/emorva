import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {decisionSql} from "../functions/api/introduction-decision.js";

test("introduction decisions require the right person, current assurance and unexpired consent",()=>{
 const db=new DatabaseSync(":memory:");
 try{
  db.exec(readFileSync(new URL("../database/schema.sql",import.meta.url),"utf8"));
  const member=db.prepare("INSERT INTO members(id,status,adult_assurance_status) VALUES (?,'active','passed')");
  for(const id of ["alice","bob","other"])member.run(id);
  const request=db.prepare("INSERT INTO introduction_requests(id,requester_id,recipient_id,intent_id,state,requester_approved_at,expires_at) VALUES (?,'alice','bob','casual','requested',datetime('now'),?)");
  const future=new Date(Date.now()+86400000).toISOString();
  request.run("intro",future);
  request.run("expired",new Date(Date.now()-86400000).toISOString());
  request.run("decline",future);
  request.run("withdraw",future);
  const accept=db.prepare(decisionSql.accept);
  assert.equal(Number(accept.run("intro","alice").changes),0);
  assert.equal(Number(accept.run("intro","other").changes),0);
  assert.equal(Number(accept.run("expired","bob").changes),0);
  db.exec("UPDATE members SET status='suspended' WHERE id='alice'");
  assert.equal(Number(accept.run("intro","bob").changes),0);
  db.exec("UPDATE members SET status='active' WHERE id='alice'");
  assert.equal(Number(accept.run("intro","bob").changes),1);
  assert.equal(Number(accept.run("intro","bob").changes),0);
  let saved=db.prepare("SELECT state,recipient_approved_at FROM introduction_requests WHERE id='intro'").get();
  assert.equal(saved.state,"both_accepted");assert.ok(saved.recipient_approved_at);
  assert.equal(db.prepare("SELECT COUNT(*) AS total FROM contact_permissions").get().total,0);
  assert.equal(Number(db.prepare(decisionSql.decline).run("decline","bob").changes),1);
  assert.equal(Number(db.prepare(decisionSql.cancel).run("intro","alice").changes),1);
  assert.equal(Number(accept.run("withdraw","bob").changes),1);
  assert.equal(Number(db.prepare(decisionSql.withdraw).run("withdraw","alice").changes),0);
  assert.equal(Number(db.prepare(decisionSql.withdraw).run("withdraw","bob").changes),1);
 }finally{db.close();}
});
