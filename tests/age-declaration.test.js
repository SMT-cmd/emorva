import test from "node:test";
import {createHmac} from "node:crypto";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {binding} from "./helpers/d1-sqlite.js";
import {emailCookie,emailSession} from "../functions/_lib/email-signin.js";
import {onRequestGet,onRequestPost} from "../functions/api/age-declaration.js";

test("signed-in adults can save one declaration, but cannot grant age assurance or act for someone else",async t=>{
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 for(const file of ["schema.sql","staged/email-web-session.sql","staged/member-age-declaration.sql"]){
  db.exec(readFileSync(new URL("../database/"+file,import.meta.url),"utf8"));
 }
 const env={DB:binding(db),EMAIL_SIGNIN_ENABLED:"true",EMORVA_AUTH_URL:"https://fixture.supabase.co",EMORVA_AUTH_PUBLISHABLE_KEY:"sb_publishable_fixture"};
 const subject="b39d5632-cda8-4cb5-9d8d-f46574ef7293",other="3f81afe7-fc7a-4786-9739-df4e0303f439";
 const origin="https://emorva.example";
 const cookie=async id=>emailCookie(await emailSession(env,{id,email_confirmed_at:"2026-01-01"},{enroll:true})).split(";")[0];
 const author=await cookie(subject),another=await cookie(other);
 const read=async(c,config=env)=>onRequestGet({env:config,request:new Request(origin+"/api/age-declaration",{headers:c?{cookie:c}:{}})});
 const save=async(body,c=author,from=origin,config=env)=>onRequestPost({env:config,request:new Request(origin+"/api/age-declaration",{method:"POST",headers:{origin:from,"content-type":"application/json",...(c?{cookie:c}:{})},body:JSON.stringify(body)})});
 const off={...env,AGE_ASSURANCE_ENABLED:"false"};
 assert.deepEqual(await (await read(author,off)).json(),{enabled:false});
 assert.equal((await save({age:27,confirmed:true},author,origin,off)).status,404);
 assert.deepEqual(await (await read(author)).json(),{recorded:false});
 assert.equal((await read()).status,401);
 assert.equal((await save({age:22,confirmed:true},"")).status,401);
 assert.equal((await save({age:22,confirmed:true},author,"https://other.example")).status,403);
 assert.deepEqual(await (await read(author)).json(),{recorded:false});
 for(const body of [{age:17,confirmed:true},{age:18.5,confirmed:true},{age:"18",confirmed:true},{age:100,confirmed:true},{age:18,confirmed:false},{age:18,confirmed:1}]){
  assert.equal((await save(body)).status,400);
 }
 const first=await save({age:18,confirmed:true,memberId:"email:"+other,verified:true});
 assert.equal(first.status,200);
 assert.match(first.headers.get("cache-control"),/no-store/);
 assert.deepEqual(await first.json(),{recorded:true});
 assert.deepEqual(await (await read(another)).json(),{recorded:false});
 assert.deepEqual(await (await read(author)).json(),{recorded:true});
 assert.equal((await save({age:62,confirmed:true})).status,200);
 const rows=db.prepare("SELECT * FROM member_age_declarations").all();
 assert.equal(rows.length,1);
 assert.equal(rows[0].member_id,"email:"+subject);
 assert.equal(rows[0].declared_18_or_older,1);
 assert.deepEqual(Object.keys(rows[0]),["member_id","declared_18_or_older","declared_at"]);
 const m=db.prepare("SELECT status,adult_assurance_status,age_assured_at FROM members WHERE id=?").get("email:"+subject);
 assert.equal(m.status,"pending");
 assert.equal(m.adult_assurance_status,"unverified");
 assert.equal(m.age_assured_at,null);
});

test("signed Telegram onboarding records an adult declaration but never independently verifies age",async t=>{
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 for(const path of ["schema.sql","staged/member-age-declaration.sql"])db.exec(readFileSync(new URL("../database/"+path,import.meta.url),"utf8"));
 const bot="fixture-only",origin="https://emorva.example";
 const env={DB:binding(db),TELEGRAM_BOT_TOKEN:bot,TELEGRAM_PUBLIC_SIGNUP_ENABLED:"true"};
 function signed(id){
  const query=new URLSearchParams({auth_date:String(Math.floor(Date.now()/1000)),user:JSON.stringify({id,first_name:"Fixture"})});
  const fields=[...query].map(([k,v])=>k+"="+v).sort().join("\n");
  query.set("hash",createHmac("sha256",createHmac("sha256","WebAppData").update(bot).digest()).update(fields).digest("hex"));
  return "tma "+query.toString();
 }
 const read=(auth,e=env)=>onRequestGet({env:e,request:new Request(origin+"/api/age-declaration",{headers:{authorization:auth}})});
 const save=(auth,body,from=origin)=>onRequestPost({env,request:new Request(origin+"/api/age-declaration",{method:"POST",headers:{authorization:auth,origin:from,"content-type":"application/json"},body:JSON.stringify(body)})});
 const one=signed(1234),two=signed(5678);
 assert.equal((await read(one.replace("1234","1235"))).status,401);
 assert.deepEqual(await (await read(one)).json(),{recorded:false});
 assert.equal((await save(one,{age:17,confirmed:true})).status,400);
 assert.equal((await save(one,{age:22,confirmed:true},"https://other.example")).status,403);
 assert.equal((await save(one,{age:22,confirmed:true})).status,200);
 assert.deepEqual(await (await read(two)).json(),{recorded:false});
 assert.deepEqual(await (await read(one)).json(),{recorded:true});
 assert.equal((await read(signed(9012),{...env,TELEGRAM_PUBLIC_SIGNUP_ENABLED:"false"})).status,403);
 const member=db.prepare("SELECT id,status,adult_assurance_status,identity_status FROM members WHERE telegram_user_id='1234'").get();
 assert.equal(member.status,"pending");assert.equal(member.adult_assurance_status,"unverified");assert.equal(member.identity_status,"unverified");
 assert.equal(db.prepare("SELECT count(*) AS n FROM member_age_declarations WHERE member_id=?").get(member.id).n,1);
});
