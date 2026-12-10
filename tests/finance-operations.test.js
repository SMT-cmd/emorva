import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import {onRequestGet,onRequestPost} from "../functions/api/finance-operations.js";
import {issueHandoff,redeemHandoff,webCookie} from "../functions/_lib/telegram-web-session.js";
import {createWebCreditRecovery,websiteBalanceSql} from "../functions/_lib/web-credit-recovery.js";
import {boot,person,prepare,valid} from "./helpers/website-fixture.js";

const origin="https://emorva.example";
const approve={caseRef:"TEST-FINANCE-001",reason:"verified_error",reviewed:true};
async function setup(){
 const ctx=boot();
 await prepare(ctx.raw,ctx.flow);
 ctx.raw.exec(readFileSync(new URL("../database/staged/telegram-web-session.sql",import.meta.url),"utf8"));
 const env={...ctx.env,OPERATIONS_ROLES_ENABLED:"true",FINANCE_OPERATIONS_ENABLED:"true",WEBSITE_CREDIT_REVERSALS_ENABLED:"true",TELEGRAM_WEB_SIGNIN_ENABLED:"true",TELEGRAM_BOT_TOKEN:"synthetic"};
 const connection=await ctx.flow.request(person("ada"),{recipientId:"tunde",intent:"fwb"});
 await ctx.flow.decide(person("tunde"),connection.id,"accept");
 ctx.raw.exec("INSERT INTO referral_credit_allocations(id,lot_id,agent_id,recipient_id,sale_reference,units) VALUES ('allocation','lot','agent','ada','TEST-FINANCE',6500)");
 const quote=await ctx.flow.quote(person("ada"),connection.id);
 const paid=await ctx.flow.settle(person("ada"),{connectionId:connection.id,quoteId:quote.quoteId});
 const accounts={finance:"10201",founder:"10202",agent:"10203",ada:"10204",tunde:"10101",outsider:"10205"};
 for(const [id,tg] of Object.entries(accounts))ctx.raw.prepare("UPDATE members SET telegram_user_id=? WHERE id=?").run(tg,id);
 const cookies={};
 async function request(who,{post,headers={},config={}}={}){
  if(who&&!cookies[who]){
   const {code,pin}=await issueHandoff(env,accounts[who]);
   cookies[who]=webCookie(await redeemHandoff(env,code,pin)).split(";")[0];
  }
  const chosen=post?onRequestPost:onRequestGet;
  return chosen({request:new Request(origin+"/api/finance-operations",{
   method:post?"POST":"GET",
   headers:{...(who?{Cookie:cookies[who]}:{}),...(post?{"content-type":"application/json",origin}:{}),...headers},
   ...(post?{body:JSON.stringify(post)}:{})
  }),env:{...env,...config}});
 }
 return {...ctx,env,connection,spendId:paid.receipt.id,request};
}
function grant(raw,id,role="finance"){
 raw.prepare("INSERT INTO staged_operations_roles(member_id,role,granted_by) VALUES (?,?,'founder')").run(id,role);
}
function revoke(raw,id){
 raw.prepare("UPDATE staged_operations_roles SET revoked_at=unixepoch(),revoked_by='founder' WHERE member_id=? AND role='finance'").run(id);
}

test("Finance queue is cookie-only, role-scoped, minimal, and excludes both participants and the supplying agent",async()=>{
 const {raw,request,spendId,connection}=await setup();
 try{
  grant(raw,"outsider","trust_safety");for(const id of ["ada","tunde","agent"])grant(raw,id);
  assert.equal((await request("finance",{config:{FINANCE_OPERATIONS_ENABLED:"false"}})).status,404);
  assert.equal((await request("finance",{headers:{Authorization:"tma not-a-website-session"}})).status,401);
  assert.equal((await request()).status,401);
  assert.equal((await request("founder")).status,403);
  assert.equal((await request("outsider")).status,403);
  const read=await request("finance");
  assert.equal(read.status,200);
  assert.match(read.headers.get("cache-control"),/private.*no-store/);
  assert.equal(read.headers.get("cross-origin-resource-policy"),"same-origin");
  const result=await read.json();
  assert.equal(result.charges.length,1);
  assert.deepEqual(Object.keys(result.charges[0]).sort(),["chargedAt","connectionId","spendId","units"]);
  assert.equal(result.charges[0].spendId,spendId);
  assert.equal(result.charges[0].connectionId,connection.id);
  for(const who of ["ada","tunde","agent"]){
   assert.deepEqual((await (await request(who)).json()).charges,[]);
   assert.equal((await request(who,{post:{...approve,spendId}})).status,409);
  }
  // A prior agent allocation still conflicts even if that referral link is later removed.
  raw.exec("DELETE FROM referral_credit_members WHERE member_id='ada'");
  assert.deepEqual((await (await request("agent")).json()).charges,[]);
  assert.throws(()=>raw.prepare("INSERT INTO staged_web_credit_reversals(id,spend_id,reviewed_by,case_ref,reason) VALUES('conflict',?,'agent','CONFLICT-TEST','verified_error')").run(spendId),/eligible Finance case required/);
  assert.equal((await request("finance",{post:{...approve,spendId},headers:{origin:"https://another.example"}})).status,403);
  assert.equal((await request("finance",{post:{...approve,spendId,reviewed:false}})).status,400);
  const done=await request("finance",{post:{...approve,spendId}});
  assert.equal(done.status,200);
  assert.equal((await done.json()).reversal.units,5000);
  assert.equal((await (await request("finance",{post:{...approve,spendId}})).json()).replayed,true);
  assert.equal(raw.prepare(websiteBalanceSql).get("ada").balance,6500);
  revoke(raw,"finance");
  assert.equal((await request("finance")).status,403);
  assert.equal((await request("finance",{post:{...approve,spendId}})).status,403);
 }finally{raw.close();}
});

test("role revocation between authorization and SQL cannot restore credits",async()=>{
 const {raw,env,spendId}=await setup();
 try{
  const original=env.DB;
  const withoutWrites={prepare(sql){return {bind(...args){const query=original.prepare(sql).bind(...args);return sql.startsWith("INSERT INTO staged_web_credit_reversals")?{...query,run(){revoke(raw,"finance");return query.run();}}:query;}}}};
  const ops=createWebCreditRecovery({...env,DB:withoutWrites});
  await assert.rejects(ops.reverse(person("finance"),{...approve,spendId}),valid(403));
  assert.throws(()=>raw.prepare("INSERT INTO staged_web_credit_reversals(id,spend_id,reviewed_by,case_ref,reason) VALUES('direct',?,'finance','DIRECT-TEST','verified_error')").run(spendId),/eligible Finance case required/);
  assert.equal(raw.prepare("SELECT count(*) AS count FROM staged_web_credit_reversals").get().count,0);
  assert.equal(raw.prepare(websiteBalanceSql).get("ada").balance,1500);
 }finally{raw.close();}
});

test("read-side query distinguishes a revoked role from an empty eligible queue",async()=>{
 const {raw,env}=await setup();
 try{
  const db={prepare(sql){if(sql.includes("WITH operator AS"))revoke(raw,"finance");return env.DB.prepare(sql);}};
  await assert.rejects(createWebCreditRecovery({...env,DB:db}).reviewQueue(person("finance")),valid(403));
 }finally{raw.close();}
});
