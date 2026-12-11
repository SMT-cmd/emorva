import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {binding} from "./helpers/d1-sqlite.js";
import {issueHandoff,redeemHandoff,webCookie} from "../functions/_lib/telegram-web-session.js";
import * as intake from "../functions/api/member-support.js";
import * as review from "../functions/api/support-review.js";

test("private help requests are idempotent, scoped, and auditable without performing deletion",async t=>{
 const raw=new DatabaseSync(":memory:");t.after(()=>raw.close());
 for(const f of ["schema.sql","staged/agent-credit-ledger.sql","staged/telegram-web-session.sql","staged/operations-roles.sql","staged/member-support.sql"])raw.exec(readFileSync(new URL("../database/"+f,import.meta.url),"utf8"));
 raw.exec(`INSERT INTO members(id,telegram_user_id,status) VALUES ('founder','123','active'),('member','124','pending'),('peer','125','active'),('trust','126','active'),('finance','127','active');
 INSERT INTO staged_founder_roles(member_id) VALUES ('founder');
 INSERT INTO staged_operations_roles(member_id,role,granted_by) VALUES ('trust','trust_safety','founder'),('finance','finance','founder');`);
 const env={DB:binding(raw),TELEGRAM_BOT_TOKEN:"fixture",TELEGRAM_WEB_SIGNIN_ENABLED:"true",OPERATIONS_ROLES_ENABLED:"true",MEMBER_SUPPORT_ENABLED:"true"};
 const cookies=await Promise.all(["123","124","125","126","127"].map(async id=>{
  const {code,pin}=await issueHandoff(env,id);
  return webCookie(await redeemHandoff(env,code,pin)).split(";")[0];
 }));
 const [founder,member,peer,trust,finance]=cookies;
 const call=(api,cookie,body,origin="https://example.test")=>api[body?"onRequestPost":"onRequestGet"]({env,request:new Request("https://example.test/api/support",{method:body?"POST":"GET",headers:{cookie,origin,"content-type":"application/json"},...(body?{body:JSON.stringify(body)}:{})})});
 assert.equal((await call(intake,"")).status,401);
 assert.equal((await call(intake,member,{kind:"privacy_deletion",subject:"peer"})).status,400);
 assert.equal((await call(intake,member,{kind:"privacy_deletion"},"https://other.example")).status,403);
 const entries=await Promise.all([1,2,3].map(()=>call(intake,member,{kind:"privacy_deletion"})));
 for(const res of entries)assert.equal(res.status,200);
 const ids=(await Promise.all(entries.map(res=>res.json()))).map(v=>v.item.id);
 assert.equal(new Set(ids).size,1);
 const id=ids[0];
 assert.deepEqual((await (await call(intake,peer)).json()).items,[]);
 for(const cookie of [founder,member,finance]){
  assert.equal((await call(review,cookie)).status,403);
  assert.equal((await call(review,cookie,{id,handled:true})).status,403);
 }
 const own=(await (await call(intake,trust,{kind:"account_help"})).json()).item.id;
 const list=await call(review,trust);assert.match(list.headers.get("cache-control"),/no-store/);
 assert.deepEqual((await list.json()).items.map(v=>v.id),[id]);
 assert.equal((await call(review,trust,{id:own,handled:true})).status,409);
 assert.equal((await call(review,trust,{id,handled:false})).status,400);
 assert.equal((await call(review,trust,{id,handled:true})).status,200);
 assert.equal((await call(review,trust,{id,handled:true})).status,409);
 assert.equal((await (await call(intake,member)).json()).items[0].state,"closed");
 assert.equal(raw.prepare("SELECT status FROM members WHERE id='member'").get().status,"pending");
 assert.deepEqual(raw.prepare("SELECT actor,action,subject FROM admin_audit").all().map(v=>({...v})),[{actor:"trust",action:"support:closed",subject:id}]);
 const next=(await (await call(intake,member,{kind:"account_help"})).json()).item.id;
 const batch=env.DB.batch.bind(env.DB);
 env.DB.batch=async statements=>{
  raw.exec("UPDATE staged_operations_roles SET revoked_at=granted_at,revoked_by='founder' WHERE member_id='trust'");
  return batch(statements);
 };
 assert.equal((await call(review,trust,{id:next,handled:true})).status,409);
 assert.equal(raw.prepare("SELECT state FROM member_support_requests WHERE id=?").get(next).state,"open");
 assert.equal(raw.prepare("SELECT count(*) AS n FROM admin_audit").get().n,1);
 env.MEMBER_SUPPORT_ENABLED="false";
 assert.deepEqual(await (await call(intake,"")).json(),{enabled:false});
 assert.equal((await call(intake,member,{kind:"account_help"})).status,404);
 assert.equal((await call(review,trust)).status,404);
});
