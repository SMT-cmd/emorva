import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {binding} from "./helpers/d1-sqlite.js";
import {authorizeDeclinedPortrait,notifyExistingDeclinedPortrait} from "../functions/_lib/crown-replacement.js";
import {flushReplacementNotices,memberReplacementRequested} from "../functions/_lib/crown-replacement-notices.js";
import {processReplacementMail} from "../providers/account-updates/worker.mjs";
const now=Date.now(),round="fixture-round",digest="f".repeat(64);
const migration=file=>readFileSync(new URL("../database/staged/"+file,import.meta.url),"utf8");
function fixture(t){
 const raw=new DatabaseSync(":memory:"),crown=new DatabaseSync(":memory:");t.after(()=>{raw.close();crown.close()});
 raw.exec(readFileSync(new URL("../database/schema.sql",import.meta.url),"utf8"));
 for(const file of ["manual-age.sql","review-clearance.sql","member-crown-replacement-notices.sql","telegram-historical-guide-invites.sql"])raw.exec(migration(file));
 raw.exec(readFileSync(new URL("../review-mail.sql",import.meta.url),"utf8"));
 for(const file of ["crown-build-wave-live.sql","crown-direct-paystack.sql","crown-declined-portrait-permits.sql"])crown.exec(migration(file));
 crown.prepare("INSERT INTO crown_rounds VALUES(?,?,?,1)").run(round,now-10000,now+86400000);
 const key=Buffer.alloc(32,7).toString("base64"),env={DB:binding(raw),CROWN_BUILD_WAVE_DB:binding(crown),TELEGRAM_MEMBER_NOTIFICATIONS_ENABLED:"true",TELEGRAM_BOT_TOKEN:"synthetic-token",SEND_KEY:"synthetic-key",JOURNEY_KEY:key};
 const add=async(id,{chat=null,opted=false,mail=false}={})=>{
  raw.prepare("INSERT INTO members(id,status,adult_assurance_status,telegram_user_id) VALUES(?,'active','passed',?)").run(id,chat);
  raw.prepare("INSERT INTO manual_age_reviews(id,member_id,age,consent_version,submitted,state) VALUES(?,?,25,?,?,'passed')").run(id+"-age",id,opted?"manual-v2-agent-telegram":"manual-v1",now-10);
  if(mail){
   const iv=crypto.getRandomValues(new Uint8Array(12)),cryptoKey=await crypto.subtle.importKey("raw",Buffer.from(key,"base64"),"AES-GCM",false,["encrypt"]);
   const box=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:new TextEncoder().encode(id)},cryptoKey,new TextEncoder().encode(id+"@example.test"));
   raw.prepare("INSERT INTO review_mail VALUES(?,?,?)").run(id,Buffer.from(iv).toString("base64")+"."+Buffer.from(box).toString("base64"),Math.floor(now/1000)+3600);
  }
  crown.prepare("INSERT INTO crown_entries VALUES(?,?,?,?,?,?,NULL,?)").run(round,id,id,"Fixture Contestant",id+".jpg",now-1000,now-500);
  crown.prepare("INSERT INTO crown_reviews VALUES(?,'decline','founder',?)").run(id+".jpg",now-500);
  crown.prepare("INSERT INTO crown_direct_entry_consents VALUES(?,?,?,?)").run(round,id,digest,now-1000);
 };
 const grant=id=>authorizeDeclinedPortrait({db:env.CROWN_BUILD_WAVE_DB,round,actor:"founder",body:{slug:id,confirm:true},now,rulesDigest:digest});
 const migrate=()=>{crown.exec(migration("crown-replacement-notices.sql"));crown.exec(migration("crown-replacement-notices.sql"));};
 const state=id=>crown.prepare("SELECT * FROM crown_replacement_notices WHERE member_id=?").get(id);
 return {raw,crown,env,add,grant,migrate,state};
}
test("transactional grant notice routes only to explicitly linked consenting private Telegram, once",async t=>{
 const f=fixture(t);f.migrate();await f.add("one",{chat:"123",opted:true,mail:true});await f.grant("one");
 assert.equal(f.state("one").state,"queued");
 const sent=[];
 const transport=async(url,opts)=>{sent.push({url,body:JSON.parse(opts.body)});return Response.json({ok:true,result:{chat:{type:"private",id:123},message_id:42}})};
 await Promise.all([flushReplacementNotices(f.env,{now,transport}),flushReplacementNotices(f.env,{now,transport})]);
 assert.equal(sent.length,1);assert.equal(sent[0].body.chat_id,"123");assert.equal(sent[0].body.protect_content,true);
 assert.equal(sent[0].body.reply_markup.inline_keyboard[0][0].url,"https://emorva.afrinethub.com.ng/crown#replace-portrait");
 assert.equal(f.state("one").state,"accepted");assert.equal(f.state("one").receipt,"42");
 await processReplacementMail(f.env,()=>assert.fail("accepted Telegram must not also email"),now);
 assert.equal(await memberReplacementRequested(f.env,"one"),true);
 assert.equal(await memberReplacementRequested(f.env,"unrelated"),false);
});
test("rejected Telegram falls back to verified email; ambiguous attempts are never replayed",async t=>{
 const f=fixture(t);f.migrate();
 await f.add("blocked",{chat:"123",opted:true,mail:true});await f.grant("blocked");
 await f.add("ambiguous",{chat:"124",opted:true,mail:true});await f.grant("ambiguous");
 await f.add("none");await f.grant("none");
 await f.add("stopped",{chat:"125",opted:true,mail:true});await f.grant("stopped");
 f.raw.prepare("INSERT INTO staged_telegram_historical_guide_stops VALUES(?,?)").run("125",now);
 let count=0;const transport=async(url,opts)=>{count++;const chat=JSON.parse(opts.body).chat_id;
  if(chat==="123")return Response.json({ok:false},{status:403});
  assert.equal(chat,"124");throw Error("synthetic timeout");
 };
 await flushReplacementNotices(f.env,{now,transport});await flushReplacementNotices(f.env,{now,transport});
 assert.equal(count,2);assert.equal(f.state("blocked").state,"email_queued");assert.equal(f.state("ambiguous").state,"check");assert.equal(f.state("none").state,"unavailable");assert.equal(f.state("stopped").state,"email_queued");
 const messages=[];
 const mail=async(url,o)=>{assert.equal(url,"https://api.resend.com/emails");messages.push(JSON.parse(o.body));return Response.json({id:"synthetic-receipt"})};
 await Promise.all([processReplacementMail(f.env,mail,now),processReplacementMail(f.env,mail,now)]);
 assert.deepEqual(messages.map(m=>m.to[0]).sort(),["blocked@example.test","stopped@example.test"]);
 for(const m of messages){assert.match(m.text,/https:\/\/emorva\.afrinethub\.com\.ng\/crown#replace-portrait/);assert.match(m.subject,/Crown portrait/);}
 assert.equal(f.state("blocked").state,"accepted");assert.equal(f.state("stopped").channel,"email");assert.equal(f.state("ambiguous").state,"check");
 assert.equal(await memberReplacementRequested(f.env,"none"),true,"private in-app notice survives absence of delivery channel");
});
test("legacy grant migration never backfills; explicit selected notification is unique; consumed requests are cancelled",async t=>{
 const f=fixture(t);await f.add("legacy");await f.grant("legacy");await f.add("other");await f.grant("other");f.migrate();
 assert.equal(f.crown.prepare("SELECT count(*) n FROM crown_replacement_notices").get().n,0);
 const request={env:f.env,db:f.env.CROWN_BUILD_WAVE_DB,round,actor:"founder",body:{slug:"legacy",confirm:true},now};
 await notifyExistingDeclinedPortrait(request);await assert.rejects(notifyExistingDeclinedPortrait(request),/already exists/);
 assert.equal(f.crown.prepare("SELECT count(*) n FROM crown_replacement_notices").get().n,1);
 f.crown.prepare("UPDATE crown_declined_portrait_permits SET consumed_ms=? WHERE slug='legacy'").run(now);
 await flushReplacementNotices(f.env,{now,transport:()=>assert.fail("closed grant must not notify")});
 assert.equal(f.state("legacy").state,"cancelled");
 assert.equal(f.state("other"),undefined);
});
test("a genuine Founder Crown flag queues one notice in member D1, not an age flag",async t=>{
 const f=fixture(t);f.migrate();await f.add("flagged",{chat:"123",opted:true});
 f.crown.exec("UPDATE crown_entries SET withdrawn_ms=NULL WHERE slug='flagged'");
 f.raw.prepare("INSERT INTO review_tasks(id,kind,applicant,ref,round,agent) VALUES('flag','crown','flagged','flagged',?,'agent')").run(round);
 f.raw.prepare("UPDATE review_tasks SET flagged=?,flag_by='founder' WHERE id='flag'").run(Math.floor(now/1000));
 f.raw.prepare("UPDATE review_tasks SET flagged=?,flag_by='founder' WHERE id='flag'").run(Math.floor(now/1000)+1);
 f.raw.prepare("INSERT INTO review_tasks(id,kind,applicant,ref,round,agent) VALUES('age','age','flagged','fixture','match','agent')").run();
 f.raw.prepare("UPDATE review_tasks SET flagged=?,flag_by='founder' WHERE id='age'").run(Math.floor(now/1000));
 assert.equal(f.raw.prepare("SELECT count(*) n FROM crown_replacement_notices").get().n,1);
 let count=0;await flushReplacementNotices(f.env,{now,transport:async()=>{count++;return Response.json({ok:true,result:{chat:{type:"private",id:123},message_id:77}})}});
 assert.equal(count,1);assert.equal(f.raw.prepare("SELECT state FROM crown_replacement_notices").get().state,"accepted");
});
