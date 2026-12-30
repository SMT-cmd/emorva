import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {changeFreeAvailability} from "../functions/_lib/free-availability.js";
import {onRequestGet} from "../functions/api/free-availability.js";

test("free availability persists, requires verified opt-in and never uses credits",async()=>{
 const db=new DatabaseSync(":memory:");
 try{
  for(const f of ["schema.sql","staged/free-availability.sql"])db.exec(readFileSync(new URL("../database/"+f,import.meta.url),"utf8"));
  db.exec("INSERT INTO members(id,telegram_user_id,status,adult_assurance_status) VALUES ('m','101','active','passed'),('n','102','active','unverified'); INSERT INTO member_profiles(member_id,visibility,permits_invites) VALUES ('m','discovery',1),('n','discovery',1); INSERT INTO wallets(id,member_id,kind,currency,balance,reserved) VALUES ('wallet','m','connection_web','WEB_CREDIT',5000,0)");
  const binding={prepare(sql:string){return {bind(...p:(string|number)[]){const q=db.prepare(sql);return {first:async()=>q.get(...p),run:async()=>({meta:{changes:Number(q.run(...p).changes)}})}}}}};
  const t=2000000;
  assert.equal((await changeFreeAvailability(binding,"102","start",t)).eligible,false);
  assert.deepEqual(await changeFreeAvailability(binding,"101","start",t),{available:true,endsAt:253402300799});
  assert.equal((await changeFreeAvailability(binding,"101","status",t+86399)).available,true);
  assert.equal((await changeFreeAvailability(binding,"101","status",t+86400)).available,true);
  await changeFreeAvailability(binding,"101","start",t);
  db.exec("UPDATE member_profiles SET visibility='hidden' WHERE member_id='m'");
  assert.equal((await changeFreeAvailability(binding,"101","status",t)).available,false);
  assert.equal((await changeFreeAvailability(binding,"101","start",t)).eligible,false);
  db.exec("UPDATE member_profiles SET visibility='discovery' WHERE member_id='m'");
  assert.equal((await changeFreeAvailability(binding,"101","status",t)).available,true);
  assert.equal((await changeFreeAvailability(binding,"101","pause",t)).available,false);
  db.exec("UPDATE member_profiles SET visibility='discovery' WHERE member_id='m'");
  assert.equal((await changeFreeAvailability(binding,"101","status",t)).available,false);
  assert.equal(db.prepare("SELECT balance FROM wallets WHERE id='wallet'").get().balance,5000);
  assert.equal((await onRequestGet({request:new Request("https://emorva.pages.dev/api/free-availability"),env:{}})).status,404);
 }finally{db.close();}
});
