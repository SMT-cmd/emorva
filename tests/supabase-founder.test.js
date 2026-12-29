import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import test from "node:test";
import {binding} from "./helpers/d1-sqlite.js";
import {emailCookie,emailSession} from "../functions/_lib/email-signin.js";
import {onRequestGet as status,onRequestPost as signin} from "../functions/api/founder-signin.js";
import {onRequestGet as workspace} from "../functions/api/founder-workspace.js";
import {onRequestGet as operations} from "../functions/api/founder-operations.js";

test("Supabase founder access requires the assigned subject and a current Emorva role",async t=>{
 const db=new DatabaseSync(":memory:");
 t.after(()=>db.close());
 for(const file of ["schema.sql","0003_connection_workflow.sql","staged/agent-credit-ledger.sql","staged/agent-applications.sql","staged/email-web-session.sql","staged/operations-roles.sql","staged/website-topups.sql"]){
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
 const call=(handler,cookie,headers={})=>handler({env,request:new Request(origin+"/api/founder",{headers:{cookie,...headers}})});
 const memberDirectory=(cookie,query="memberPage=0&gender=all",headers={})=>workspace({env,request:new Request(origin+"/api/founder-workspace?"+query,{headers:{cookie,...headers}})});
 const grant=db.prepare("INSERT INTO staged_founder_roles(member_id) VALUES (?)");
 assert.deepEqual(await (await call(status,ownerCookie)).json(),{signedIn:false,provider:"supabase"});
 assert.equal((await call(workspace,ownerCookie)).status,401);
 grant.run("email:"+other);
 assert.equal((await call(workspace,otherCookie)).status,401);
 grant.run("email:"+owner);
 assert.match((await call(status,ownerCookie)).headers.get("set-cookie"),/Max-Age=2592000; Secure; HttpOnly; SameSite=Strict/);
 assert.equal((await call(status,otherCookie)).headers.get("set-cookie"),null);
 assert.deepEqual(await (await call(status,ownerCookie)).json(),{signedIn:true,provider:"supabase"});
 assert.deepEqual(await (await call(status,otherCookie)).json(),{signedIn:false,provider:"supabase"});
 assert.equal((await call(workspace,ownerCookie)).status,200);
 assert.equal((await call(operations,ownerCookie)).status,200);
 db.exec("INSERT INTO members(id,status,telegram_user_id) VALUES('woman','pending','98765'),('man','active',NULL),('unknown','pending',NULL),('deleted','deleted',NULL)");
 db.exec("INSERT INTO member_profiles(member_id,public_name,gender,bio) VALUES('woman','Ada','female','private bio'),('man','Tunde','male','another secret'),('deleted','Deleted account','female','private')");
 assert.equal((await memberDirectory(otherCookie)).status,401);
 assert.equal((await memberDirectory("", "memberPage=0")).status,401);
 assert.equal((await memberDirectory(ownerCookie,"memberPage=0",{authorization:"tma ignored"})).status,401);
 assert.equal((await memberDirectory(ownerCookie,"memberPage=bad")).status,400);
 assert.equal((await memberDirectory(ownerCookie,"memberPage=0&gender=invalid")).status,400);
 const initial=await memberDirectory(ownerCookie);
 assert.equal(initial.headers.get("cache-control"),"no-store");
 const directory=await initial.json();
 assert.equal(directory.total,4);
 assert.deepEqual(directory.totals,{female:1,male:1,nonbinary:0,undeclared:2});
 assert.ok(directory.members.every(r=>!r.id&&!r.bio&&!r.telegram_user_id));
 const women=await (await memberDirectory(ownerCookie,"memberPage=0&gender=female")).json();
 assert.equal(women.total,1);
 assert.equal(women.members[0].name,"Ada");
 assert.equal(women.members[0].telegramLinked,1);
 assert.equal(women.members[0].ageStatus,"unverified");
 assert.equal((await (await memberDirectory(ownerCookie,"memberPage=99&gender=male")).json()).page,0);

 assert.equal((await call(workspace,ownerCookie,{authorization:"tma ignored"})).status,401);
 assert.equal(db.prepare("SELECT adult_assurance_status FROM members WHERE id=?").get("email:"+owner).adult_assurance_status,"unverified");
 db.prepare("DELETE FROM staged_founder_roles WHERE member_id=?").run("email:"+owner);
 assert.equal((await memberDirectory(ownerCookie)).status,401);
 assert.equal((await call(workspace,ownerCookie)).status,401);
 grant.run("email:"+owner);
 const logout=await signin({env,request:new Request(origin+"/api/founder-signin",{
  method:"POST",headers:{cookie:ownerCookie,origin,"content-type":"application/json"},body:JSON.stringify({action:"logout"}),
 })});
 assert.equal(logout.status,200);
 assert.equal((await call(workspace,ownerCookie)).status,401);
});
