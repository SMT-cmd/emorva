import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import test from "node:test";
import {binding} from "./helpers/d1-sqlite.js";
import {emailCookie,emailSession} from "../functions/_lib/email-signin.js";
import {onRequestGet as status,onRequestPost as signin} from "../functions/api/founder-signin.js";
import {onRequestPost as decide} from "../functions/api/founder-workspace.js";
import {onRequestGet as operations} from "../functions/api/founder-operations.js";

test("Agent approval verifies the stored decision across trigger writes and retries",async t=>{
 const db=new DatabaseSync(":memory:");
 t.after(()=>db.close());
 for(const file of ["schema.sql","0003_connection_workflow.sql","staged/agent-credit-ledger.sql","staged/agent-applications.sql","staged/email-web-session.sql","staged/operations-roles.sql","staged/website-topups.sql","staged/agent-onboarding-aliases.sql"]){
  db.exec(readFileSync(new URL("../database/"+file,import.meta.url),"utf8"));
 }
 const owner="aa8aa11a-abab-4a11-9a11-aabbccdde011",other="bb8bb22b-baba-4b22-8b22-bbccddeea022";
 const env={DB:binding(db),EMAIL_SIGNIN_ENABLED:"true",EMORVA_AUTH_URL:"https://fixture.supabase.co",
  EMORVA_AUTH_PUBLISHABLE_KEY:"sb_publishable_fixture",FOUNDER_SUPABASE_SIGNIN_ENABLED:"true",
  FOUNDER_SUPABASE_SUBJECT:owner,OPERATIONS_ROLES_ENABLED:"true"};
 const email="same-display@example.test";
 const session=async id=>emailCookie(await emailSession(env,{id,email,email_confirmed_at:"2026-01-01"},{enroll:true})).split(";")[0];
 const ownerCookie=await session(owner),otherCookie=await session(other);
 const origin="https://emorva.example";

 db.prepare("INSERT INTO staged_founder_roles(member_id) VALUES (?)").run("email:"+owner);
 for(const id of ["alpha","beta"]){
  db.prepare("INSERT INTO members(id,status) VALUES(?,'active')").run(id);
  db.prepare("INSERT INTO staged_agent_applications(member_id,display_name) VALUES(?,?)").run(id,id);
 }
 const post=(action,memberId="alpha",cookie=ownerCookie)=>decide({env,request:new Request(origin+"/api/founder-workspace",{method:"POST",headers:{origin,cookie,"content-type":"application/json"},body:JSON.stringify({action,memberId})})});
 assert.equal((await post("approve","alpha",otherCookie)).status,401);
 // Include trigger effects in the adapter's write count.
 const prepare=env.DB.prepare;
 env.DB.prepare=sql=>{
  const stmt=prepare(sql);
  if(!sql.startsWith("UPDATE staged_agent_applications"))return stmt;
  return {bind(...args){const bound=stmt.bind(...args);return {...bound,async run(){
   const count=()=>db.prepare("SELECT total_changes() AS n").get().n;
   const before=count();await bound.run();return {meta:{changes:count()-before}};
  }}}};
 };
 const links=()=>db.prepare("SELECT a.referral_code,l.alias FROM referral_credit_agents a JOIN agent_onboarding_aliases l ON l.agent_id=a.agent_id").all();
 assert.deepEqual(await (await post("approve")).json(),{ok:true,state:"approved"});
 const first=links();assert.equal(first.length,1);
 assert.equal((await post("approve")).status,200);
 assert.equal((await post("decline")).status,409);
 assert.equal((await post("decline","beta")).status,200);
 assert.equal((await post("approve","beta")).status,409);
 assert.equal((await post("approve","missing")).status,409);
 assert.deepEqual(links(),first);
});
