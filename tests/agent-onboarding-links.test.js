import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {binding} from "./helpers/d1-sqlite.js";
import {onRequestGet as crownLanding} from "../functions/a/[alias]/crown.js";
import {onRequestGet as resolve} from "../functions/a/[alias].js";
import {onRequestPost as lookup} from "../functions/api/agent-onboarding-link.js";

const migrate=(db,file)=>db.exec(readFileSync(new URL("../database/"+file,import.meta.url),"utf8"));

test("short onboarding aliases backfill and are generated for new approved agents without exposing identity",async t=>{
 const sql=new DatabaseSync(":memory:");
 t.after(()=>sql.close());
 for(const f of ["schema.sql","staged/agent-credit-ledger.sql","staged/agent-applications.sql","staged/website-topups.sql"])migrate(sql,f);
 const seed=(id,code)=>{
  sql.prepare("INSERT INTO members(id,status) VALUES (?,'active')").run(id);
  sql.prepare("INSERT INTO staged_agent_applications(member_id,display_name) VALUES (?,'Should not leak')").run(id);
  sql.prepare("UPDATE staged_agent_applications SET state='approved',referral_code=?,decided_by='founder',decided_at=datetime('now') WHERE member_id=?").run(code,id);
 };
 sql.exec("INSERT INTO members(id,status) VALUES ('founder','active'); INSERT INTO staged_founder_roles(member_id) VALUES ('founder')");
 seed("old","agent-a-onboarding-code");
 migrate(sql,"staged/agent-onboarding-aliases.sql");
 seed("new","agent-b-onboarding-code");
 const env={DB:binding(sql),WEBSITE_AGENT_WORKSPACE_ENABLED:"true"};
 const share=code=>lookup({env,request:new Request("https://emorva.example/api/agent-onboarding-link",{method:"POST",body:JSON.stringify({code})})});
 const alias=async code=>{
  const res=await share(code);
  assert.equal(res.status,200);
  assert.equal(res.headers.get("cache-control"),"no-store");
  const body=await res.json();
  assert.deepEqual(Object.keys(body),["alias"]);
  assert.match(body.alias,/^(?:[a-f0-9]{8}|[a-f0-9]{10})$/);
  return body.alias;
 };
 const old=await alias("agent-a-onboarding-code"), fresh=await alias("agent-b-onboarding-code");
 assert.notEqual(old,fresh);
 migrate(sql,"staged/agent-onboarding-aliases.sql");
 assert.equal(await alias("agent-a-onboarding-code"),old);
 for(const [alias,code] of [[old,"agent-a-onboarding-code"],[fresh,"agent-b-onboarding-code"]]){
  const response=await resolve({env,params:{alias:alias.toUpperCase()}});
  assert.equal(response.status,302);
  assert.equal(response.headers.get("cache-control"),"no-store");
  assert.equal(response.headers.get("referrer-policy"),"no-referrer");
  assert.equal(response.headers.get("location"),"/sign-in/email?join="+code);
  const crown=await crownLanding({env,params:{alias}});
  assert.equal(crown.status,302);
  assert.equal(crown.headers.get("location"),"/crown?via="+alias);
  assert.ok(!crown.headers.get("location").includes(code));
  const signup=await resolve({env,params:{alias},request:new Request("https://emorva.example/a/"+alias+"?return=%2Fcrown")});
  assert.equal(signup.headers.get("location"),"/sign-in/email?join="+code+"&mode=signup&return=%2Fcrown&via="+alias);
  const injected=await resolve({env,params:{alias},request:new Request("https://emorva.example/a/"+alias+"?return=https://evil.test")});
  assert.equal(injected.headers.get("location"),"/sign-in/email?join="+code);

 }
 for(const value of ["https://others.example","nonhexhh","0000","bad/token","aaa126f"])
  assert.equal((await resolve({env,params:{alias:value}})).status,404);
 assert.equal((await share("identifying-agent-id")).status,404);
 sql.exec("UPDATE referral_credit_agents SET state='suspended' WHERE agent_id='old'");
 assert.equal((await resolve({env,params:{alias:old}})).status,404);
 assert.equal((await crownLanding({env,params:{alias:old}})).status,404);
 assert.equal((await share("agent-a-onboarding-code")).status,404);
 sql.exec("UPDATE members SET status='suspended' WHERE id='new'");
 assert.equal((await resolve({env,params:{alias:fresh}})).status,404);
 env.WEBSITE_AGENT_WORKSPACE_ENABLED="false";
 assert.equal((await resolve({env,params:{alias:old}})).status,404);
});

test("approval and onboarding eligibility remain separate; missing aliases can be repaired without altering roles or stock",async t=>{
 const {agentOnboardingStatus,prepareAgentOnboardingLink}=await import("../functions/_lib/agent-onboarding-links.js");
 const sql=new DatabaseSync(":memory:");t.after(()=>sql.close());
 for(const f of ["schema.sql","staged/agent-credit-ledger.sql","staged/agent-applications.sql","staged/website-topups.sql","staged/agent-onboarding-aliases.sql"])migrate(sql,f);
 sql.exec("INSERT INTO members(id,status) VALUES ('founder','active'),('verified-agent','active'),('pending-agent','pending'),('applicant','active'); INSERT INTO staged_founder_roles(member_id) VALUES ('founder')");
 const apply=sql.prepare("INSERT INTO staged_agent_applications(member_id,display_name) VALUES (?,?)");
 for(const id of ["verified-agent","pending-agent","applicant"])apply.run(id,"Synthetic "+id);
 const approve=sql.prepare("UPDATE staged_agent_applications SET state='approved',referral_code=?,decided_by='founder',decided_at=datetime('now') WHERE member_id=?");
 approve.run("verified-agent-code-123456","verified-agent");approve.run("pending-agent-code-1234567","pending-agent");
 const env={DB:binding(sql),WEBSITE_AGENT_WORKSPACE_ENABLED:"true"};
 const ready=await agentOnboardingStatus(env,"verified-agent");assert.equal(ready.state,"ready");
 assert.deepEqual(await prepareAgentOnboardingLink(env,"verified-agent"),ready);
 assert.deepEqual(await agentOnboardingStatus(env,"pending-agent"),{state:"verification-required"});
 assert.deepEqual(await prepareAgentOnboardingLink(env,"pending-agent"),{state:"verification-required"});
 assert.deepEqual(await prepareAgentOnboardingLink(env,"applicant"),{state:"not-approved"});
 // Synthetic missing alias fixture only: a production alias is never deleted or rotated.
 sql.exec("DELETE FROM agent_onboarding_aliases WHERE agent_id='verified-agent'");
 assert.deepEqual(await agentOnboardingStatus(env,"verified-agent"),{state:"missing-link"});
 const fixed=await prepareAgentOnboardingLink(env,"verified-agent");assert.equal(fixed.state,"ready");
 assert.equal((await resolve({env,params:{alias:fixed.alias}})).headers.get("location"),"/sign-in/email?join=verified-agent-code-123456");
 assert.deepEqual(await prepareAgentOnboardingLink(env,"verified-agent"),fixed);
 assert.equal(sql.prepare("SELECT COUNT(*) n FROM referral_credit_lots").get().n,0);
 assert.equal(sql.prepare("SELECT COUNT(*) n FROM staged_founder_roles").get().n,1);
 assert.equal(sql.prepare("SELECT status FROM members WHERE id='pending-agent'").get().status,"pending");
 assert.equal(sql.prepare("SELECT state FROM staged_agent_applications WHERE member_id='applicant'").get().state,"pending");
 sql.exec("UPDATE referral_credit_agents SET state='suspended' WHERE agent_id='verified-agent'");
 assert.deepEqual(await prepareAgentOnboardingLink(env,"verified-agent"),{state:"unavailable"});
 assert.equal((await resolve({env,params:{alias:fixed.alias}})).status,404);
 assert.deepEqual(await prepareAgentOnboardingLink({...env,WEBSITE_AGENT_WORKSPACE_ENABLED:"false"},"verified-agent"),{state:"disabled"});
});
