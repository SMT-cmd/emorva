import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import assert from "node:assert/strict";
import test from "node:test";
import {binding} from "./helpers/d1-sqlite.js";
import {issueFounderChallenge,finishFounderSignin,getFounder,sessionCookie,exactFounderEmail} from "../functions/_lib/founder-signin.js";
import {onRequestPost} from "../functions/api/founder-signin.js";

test("two verified addresses use the same founder, not two founders; nonce cannot be replayed",async()=>{
 const db=new DatabaseSync(":memory:");
 try{
  for(const f of ["schema.sql","staged/agent-credit-ledger.sql","staged/founder-signin.sql"])db.exec(readFileSync(new URL("../database/"+f,import.meta.url),"utf8"));
  db.exec("INSERT INTO members(id,status) VALUES ('founder','active'); INSERT INTO staged_founder_roles(member_id) VALUES ('founder')");
  const emails=["first.fixture@gmail.com","second.fixture@gmail.com"];
  const env={FOUNDER_SIGNIN_ENABLED:"true",FOUNDER_MEMBER_ID:"founder",FOUNDER_GOOGLE_CLIENT_ID:"fake.apps.googleusercontent.com",FOUNDER_LOGIN_EMAILS:JSON.stringify(emails),DB:binding(db)};
  for(const [index,email] of emails.entries()){
   const nonce=await issueFounderChallenge(env);
   const verify=async()=>({email,email_verified:true,sub:"fixture-"+index,nonce});
   const token=await finishFounderSignin(env,{credential:"signed-test-token",nonce},verify);
   const req=new Request("https://example.test/founder",{headers:{cookie:sessionCookie+"="+token}});
   assert.equal((await getFounder(req,env)).memberId,"founder");
   await assert.rejects(finishFounderSignin(env,{credential:"signed-test-token",nonce},verify),x=>x.status===409);
  }
  assert.equal(db.prepare("SELECT COUNT(DISTINCT member_id) as total FROM staged_founder_signins").get().total,1);
  const nonce=await issueFounderChallenge(env);
  assert.equal(exactFounderEmail({email:emails[0],email_verified:false,nonce,sub:"not-verified"},emails,nonce),false);
  await assert.rejects(finishFounderSignin(env,{credential:"signed-test-token",nonce},async()=>({email:"other@gmail.com",email_verified:true,sub:"outsider",nonce})),x=>x.status===403);
  const blocked=await onRequestPost({request:new Request("https://example.test/api/founder-signin",{method:"POST",headers:{origin:"https://unrelated.test"},body:JSON.stringify({action:"start"})}),env});
  assert.equal(blocked.status,403);
  const disabled=await onRequestPost({request:new Request("https://example.test/api/founder-signin",{method:"POST"}),env:{...env,FOUNDER_SIGNIN_ENABLED:"false"}});
  assert.equal(disabled.status,404);
 }finally{db.close();}
});
