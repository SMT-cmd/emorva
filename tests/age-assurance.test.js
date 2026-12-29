import test from "node:test";
import {createHmac} from "node:crypto";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {binding} from "./helpers/d1-sqlite.js";
import {emailCookie,emailSession} from "../functions/_lib/email-signin.js";
import {onRequestGet,onRequestPost} from "../functions/api/age-assurance.js";

test("manual review is private, consent-based, member scoped and founder decided",async t=>{
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 for(const file of ["schema.sql","staged/email-web-session.sql","staged/manual-age.sql"]){
  db.exec(readFileSync(new URL("../database/"+file,import.meta.url),"utf8"));
 }
 const env={DB:binding(db),EMAIL_SIGNIN_ENABLED:"true",EMORVA_AUTH_URL:"https://fixture.supabase.co",EMORVA_AUTH_PUBLISHABLE_KEY:"sb_publishable_fixture"};
 const subject="b39d5632-cda8-4cb5-9d8d-f46574ef7293",other="3f81afe7-fc7a-4786-9739-df4e0303f439";
 const origin="https://emorva.example";
 const cookie=async id=>emailCookie(await emailSession(env,{id,email_confirmed_at:"2026-01-01"},{enroll:true})).split(";")[0];
 const author=await cookie(subject),another=await cookie(other);

 db.exec("CREATE TABLE staged_founder_roles(member_id TEXT PRIMARY KEY)");
 db.exec(readFileSync(new URL("../database/staged/age-alerts.sql",import.meta.url),"utf8"));
 db.prepare("INSERT INTO staged_founder_roles VALUES(?)").run("email:"+other);
 db.prepare("INSERT INTO member_profiles(member_id,public_name,age_years) VALUES(?,?,?)").run("email:"+subject,"Member",27);
 const files=new Map();
 Object.assign(env,{FOUNDER_SUPABASE_SIGNIN_ENABLED:"true",FOUNDER_SUPABASE_SUBJECT:other,REVIEW_PHOTOS:{
  put:async(k,v)=>files.set(k,v),get:async k=>files.has(k)?{json:()=>JSON.parse(files.get(k))}:null,
  head:async k=>files.has(k),delete:async k=>files.delete(k)
 }});
 const post=(cookie,b,from=origin)=>onRequestPost({env,request:new Request(origin+"/api/age-assurance",{method:"POST",headers:{origin:from,cookie,"content-type":"application/json"},body:JSON.stringify(b)})});
 const get=(cookie,s="")=>onRequestGet({env,request:new Request(origin+"/api/age-assurance"+s,{headers:{cookie}})});
 const img=n=>"data:image/jpeg;base64,"+Buffer.from([255,216,255,...Array(500).fill(n),255,217]).toString("base64");
 const input={telegram:true,age:27,action:"submit",consent:true,version:"manual-v1",document:img(1),selfie:img(2)};
 assert.equal((await post(author,input,"https://other.test")).status,403);
 assert.equal((await post(author,{...input,consent:false})).status,400);
 assert.equal((await post(author,{...input,age:17})).status,400);
 assert.equal((await post(author,{...input,selfie:""})).status,400);
 assert.equal((await post(author,{...input,age:25})).status,409);
 assert.equal(files.size,0);
 const token=(await (await post(another,{action:"pairAlerts"})).json()).url.split("reviews_")[1];
 const {connectAlerts,flushAlerts}=await import("../functions/_lib/age-alerts.js");
 const sent=[];
 const transport=async(_,opts)=>{
  const v=JSON.parse(opts.body);sent.push(v);
  return Response.json({ok:true,result:{chat:{type:"private",id:Number(v.chat_id)}}});
 };
 Object.assign(env,{TELEGRAM_BOT_TOKEN:"fixture",TELEGRAM_MEMBER_NOTIFICATIONS_ENABLED:"true"});
 assert.equal(await connectAlerts(env,token,"123",transport),true);
 assert.equal(await connectAlerts(env,token,"555",transport),false);
 const first=await (await post(author,input)).json();
 assert.equal(first.state,"pending");
 await flushAlerts(env,async()=>Response.json({ok:false,parameters:{retry_after:5}},{status:429}));
 assert.equal(db.prepare("SELECT error FROM age_alerts").get().error,"telegram_429");
 await flushAlerts(env,transport);
 assert.equal(sent.length,1);
 db.exec("UPDATE age_alerts SET due=0");
 await Promise.all([flushAlerts(env,transport),flushAlerts(env,transport)]);
 assert.equal(sent.length,2);
 assert.equal(sent[1].chat_id,"123");
 assert.match(sent[1].text,/new age review/);
 assert.equal((await post(author,input)).status,409);
 assert.equal((await get(author,"?queue")).status,403);
 assert.equal((await post(author,{id:first.id,action:"view"})).status,403);
 assert.equal((await post(another,{id:first.id,action:"withdraw"})).status,409);
 assert.equal((await post(author,{id:first.id,action:"withdraw"})).status,200);
 await flushAlerts(env,transport);
 assert.equal(sent.length,2);
 assert.equal(files.size,0);
 const second=await (await post(author,input)).json();
 assert.equal((await post(another,{id:second.id,action:"retry"})).status,200);
 assert.equal(files.size,0);
 await flushAlerts(env,transport);
 assert.equal(sent.length,2);
 db.prepare("UPDATE members SET telegram_user_id='456' WHERE id=?").run("email:"+subject);
 await flushAlerts(env,transport);
 assert.match(sent.at(-1).text,/new photos/);
 assert.equal(sent.at(-1).chat_id,"456");
 const {id}=await (await post(author,input)).json();
 assert.equal((await (await get(another,"?queue")).json()).items[0].id,id);
 assert.equal((await post(author,{id,action:"verify"})).status,403);
 assert.equal((await post(another,{id,action:"verify"})).status,409);
 assert.equal((await (await post(another,{id,action:"view"})).json()).selfie,input.selfie);
 assert.equal((await post(another,{id,action:"verify"})).status,200);
 assert.equal((await post(another,{id,action:"verify"})).status,409);
 assert.equal((await (await get(author)).json()).state,"passed");
 await flushAlerts(env,transport);
 assert.match(sent.at(-1).text,/verified/);
 assert.equal(sent.at(-1).chat_id,"456");
 assert.equal(sent.length,4);
 assert.ok(!JSON.stringify(sent).includes("data:image"));
 assert.equal(files.size,0);
 assert.equal(db.prepare("SELECT status FROM members WHERE id=?").get("email:"+subject).status,"active");
});
