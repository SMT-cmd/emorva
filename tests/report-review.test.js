import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {binding} from "./helpers/d1-sqlite.js";
import {issueHandoff,redeemHandoff,webCookie} from "../functions/_lib/telegram-web-session.js";
import {onRequestGet,onRequestPost} from "../functions/api/report-review.js";

async function fixture(t) {
 const raw=new DatabaseSync(":memory:");
 t.after(()=>raw.close());
 for(const f of ["schema.sql","staged/agent-credit-ledger.sql","staged/telegram-web-session.sql","staged/operations-roles.sql"])raw.exec(readFileSync(new URL("../database/"+f,import.meta.url),"utf8"));
 raw.exec(`INSERT INTO members(id,telegram_user_id,status) VALUES ('founder','123','active'),('member','124','active'),('subject','125','active'),('trust','126','active'),('finance','127','active');
 INSERT INTO staged_founder_roles(member_id) VALUES ('founder');
 INSERT INTO staged_operations_roles(member_id,role,granted_by) VALUES ('trust','trust_safety','founder'),('finance','finance','founder');
 INSERT INTO reports(id,reporter_id,reported_member_id,kind) VALUES ('fixture','member','subject','unsafe_behavior'),('own','trust','subject','other'),('subject-conflict','member','trust','other');`);
 const env={DB:binding(raw),TELEGRAM_BOT_TOKEN:"fixture",TELEGRAM_WEB_SIGNIN_ENABLED:"true",FOUNDER_TELEGRAM_SIGNIN_ENABLED:"true",FOUNDER_TELEGRAM_USER_ID:"123",MEMBER_REPORTS_ENABLED:"true",REPORT_REVIEW_ENABLED:"true",OPERATIONS_ROLES_ENABLED:"true"};
 const signed=async id=>{const {code,pin}=await issueHandoff(env,id);return webCookie(await redeemHandoff(env,code,pin)).split(";")[0];};
 const founder=await signed("123"),ordinary=await signed("124"),trust=await signed("126"),finance=await signed("127");
 const address="https://example.test/api/report-review";
 const get=(cookie=trust,headers={})=>onRequestGet({env,request:new Request(address,{headers:{cookie,...headers}})});
 const close=(id,origin="https://example.test",cookie=trust)=>onRequestPost({env,request:new Request(address,{method:"POST",headers:{origin,cookie,"content-type":"application/json"},body:JSON.stringify({id,outcome:"reviewed_no_action"})})});
 return {raw,env,founder,ordinary,finance,trust,get,close};
}

test("only the delegated, uninvolved trust reviewer can list and close an incoming report",async t=>{
 const {raw,env,founder,ordinary,finance,trust,get,close}=await fixture(t);
 assert.equal((await get("")).status,401);
 for(const unauthorized of [founder,ordinary,finance]){
  assert.equal((await get(unauthorized)).status,403);
  assert.equal((await close("fixture",undefined,unauthorized)).status,403);
 }
 assert.equal((await get(trust,{"sec-fetch-site":"same-site"})).status,403);
 const res=await get();assert.equal(res.status,200);
 assert.match(res.headers.get("cache-control"),/no-store/);
 const response=await res.json();
 assert.deepEqual(response.items.map(v=>v.id),["fixture"]);
 assert.ok(response.items.every(v=>!("reporter_id" in v)&&!("reporter" in v)));
 assert.equal((await close("fixture","https://external.test")).status,403);
 assert.equal((await close("own")).status,409);
 assert.equal((await close("subject-conflict")).status,409);
 assert.equal((await close("fixture")).status,200);
 assert.equal((await close("fixture")).status,409);
 assert.deepEqual({...raw.prepare("SELECT actor,action,subject FROM admin_audit").get()},{actor:"trust",action:"report:reviewed_no_action",subject:"fixture"});
 env.REPORT_REVIEW_ENABLED="false";
 assert.equal((await get()).status,404);
});

test("revoking the grant just before report closure prevents both the state change and the audit entry",async t=>{
 const {raw,env,get,close}=await fixture(t);
 assert.equal((await get()).status,200);
 const batch=env.DB.batch.bind(env.DB);
 env.DB.batch=async stmts=>{
  raw.exec("UPDATE staged_operations_roles SET revoked_at=granted_at, revoked_by='founder' WHERE member_id='trust' AND role='trust_safety'");
  return batch(stmts);
 };
 assert.equal((await close("fixture")).status,409);
 assert.equal(raw.prepare("SELECT state FROM reports WHERE id='fixture'").get().state,"open");
 assert.equal(raw.prepare("SELECT count(*) n FROM admin_audit").get().n,0);
 assert.equal((await get()).status,403);
 assert.equal((await close("fixture")).status,403);
});
