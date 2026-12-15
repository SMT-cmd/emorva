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
 for(const file of ["schema.sql","staged/agent-credit-ledger.sql","staged/agent-applications.sql","staged/email-web-session.sql","staged/operations-roles.sql","staged/website-topups.sql"]){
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
 const grant=db.prepare("INSERT INTO staged_founder_roles(member_id) VALUES (?)");
 assert.deepEqual(await (await call(status,ownerCookie)).json(),{signedIn:false,provider:"supabase"});
 assert.equal((await call(workspace,ownerCookie)).status,401);
 grant.run("email:"+other);
 assert.equal((await call(workspace,otherCookie)).status,401);
 grant.run("email:"+owner);
 assert.deepEqual(await (await call(status,ownerCookie)).json(),{signedIn:true,provider:"supabase"});
 assert.deepEqual(await (await call(status,otherCookie)).json(),{signedIn:false,provider:"supabase"});
 assert.equal((await call(workspace,ownerCookie)).status,200);
 assert.equal((await call(operations,ownerCookie)).status,200);
 assert.equal((await call(workspace,ownerCookie,{authorization:"tma ignored"})).status,401);
 assert.equal(db.prepare("SELECT adult_assurance_status FROM members WHERE id=?").get("email:"+owner).adult_assurance_status,"unverified");
 db.prepare("DELETE FROM staged_founder_roles WHERE member_id=?").run("email:"+owner);
 assert.equal((await call(workspace,ownerCookie)).status,401);
 grant.run("email:"+owner);
 const logout=await signin({env,request:new Request(origin+"/api/founder-signin",{
  method:"POST",headers:{cookie:ownerCookie,origin,"content-type":"application/json"},body:JSON.stringify({action:"logout"}),
 })});
 assert.equal(logout.status,200);
 assert.equal((await call(workspace,ownerCookie)).status,401);
});
