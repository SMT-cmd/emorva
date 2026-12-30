import {test} from "node:test";
import assert from "node:assert/strict";
import {createHmac,randomUUID} from "node:crypto";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {binding} from "./helpers/d1-sqlite.js";
import {onRequestGet as status,onRequestPost as toggle} from "../functions/api/free-availability.js";
import {onRequestPost as telegramWeb} from "../functions/api/telegram-web-signin.js";
import {onRequestPost as discover} from "../functions/api/search.js";
import {onRequestGet as list,onRequestPost as invite} from "../functions/api/introductions.js";
import {onRequestPost as decide} from "../functions/api/introduction-decision.js";
import {onRequestGet as readProfile,onRequestPost as saveProfile} from "../functions/api/me.js";
import {emailCookie,emailSession} from "../functions/_lib/email-signin.js";

const origin="https://emorva.example";
const mac=(key,value)=>createHmac("sha256",key).update(value).digest();
const signed=(env,id)=>{
 const q=new URLSearchParams({auth_date:String(Math.floor(Date.now()/1000)),user:JSON.stringify({id})});
 q.set("hash",mac(mac("WebAppData",env.TELEGRAM_BOT_TOKEN),[...q].sort().map(a=>a.join("=")).join("\n")).toString("hex"));
 return "tma "+q.toString();
};
function boot(){
 const raw=new DatabaseSync(":memory:");
 for(const f of ["schema.sql","0002_member_features.sql","0003_connection_workflow.sql","staged/member-location.sql","staged/free-availability.sql","staged/telegram-web-session.sql","staged/email-web-session.sql"]){
  raw.exec(readFileSync(new URL("../database/"+f,import.meta.url),"utf8"));
 }
 const env={DB:binding(raw),TELEGRAM_BOT_TOKEN:"fixture-only",FREE_AVAILABILITY_ENABLED:"true",TELEGRAM_WEB_SIGNIN_ENABLED:"true"};
 const run=(fn,body,auth={})=>fn({env,request:new Request(origin+"/api/fixture",{
  method:body===undefined?"GET":"POST",
  headers:{origin,...(body===undefined?{}:{"content-type":"application/json"}),...auth},
  ...(body===undefined?{}:{body:JSON.stringify(body)})
 })});
 const as=id=>({authorization:signed(env,id)});
 const browser=async id=>{
  const oneTime=(await (await run(telegramWeb,{action:"issue"},as(id))).json());
  const r=await run(telegramWeb,{action:"redeem",...oneTime});
  assert.equal(r.status,200);
  return {cookie:r.headers.get("set-cookie").split(";")[0]};
 };
 const create=(id,tg=null)=>{
  raw.prepare("INSERT INTO members(id,telegram_user_id,status,adult_assurance_status) VALUES(?,?,'active','passed')").run(id,tg);
 };
 const profile=id=>{
  raw.prepare("INSERT INTO member_profiles(member_id,public_name,age_years,city,visibility,permits_invites) VALUES (?,'Synthetic Member',30,'Lagos','discovery',1)").run(id);
  raw.prepare("INSERT INTO member_intents(member_id,intent_id,enabled) VALUES (?,'friends',1)").run(id);
 };
 const oldReserve=id=>{
  const now=new Date();
  raw.prepare("INSERT INTO availability_sessions(id,member_id,intent_id,started_at,expires_at,state,reserve_credits) VALUES (?,?,'friends',?,?,'reserved',0)")
   .run(randomUUID(),id,now.toISOString(),new Date(now.getTime()+3600000).toISOString());
 };
 return {raw,env,run,as,browser,create,profile,oldReserve};
}
test("website and Telegram share the same free opt-in; discover, invite and accept without a founder or payment",async t=>{
 const sample=boot();
 const {raw,env,run,as,browser,create,profile}=sample;
 t.after(()=>raw.close());
 // Never contact a real provider in synthetic acceptance.
 t.mock.method(globalThis,"fetch",async()=>new Response("{}",{status:200}));
 const sender=randomUUID(),target=randomUUID(),outsider=randomUUID();
 create(sender,"10");create(target,"11");create(outsider,"12");profile(target);
 const host=await browser(11);
 const incoming=await run(toggle,{action:"start",memberId:sender},host);
 assert.equal(incoming.status,200);
 assert.deepEqual(await (await run(status,undefined,as(11))).json(),await incoming.json());
 assert.equal(raw.prepare("SELECT member_id FROM member_free_availability").get().member_id,target);
 assert.equal(raw.prepare("SELECT count(*) n FROM availability_sessions").get().n,0);
 const before=raw.prepare("SELECT count(*) n FROM ledger_entries").get().n;
 assert.equal(before,0,"availability is not a purchase, reserve or search");
 const args={intent:"friends",city:"Lagos",minAge:18,maxAge:60};
 const query={"idempotency-key":randomUUID(),...as(10)};
 assert.equal((await (await run(discover,args,query)).json()).matches[0].id,target);
 assert.equal((await run(invite,{intent:"fwb",recipientId:target},as(10))).status,404,"category opt-in remains necessary");
 const interest={intent:"friends",recipientId:target};
 const [first,second]=await Promise.all([run(invite,interest,as(10)),run(invite,interest,as(10))]);
 assert.equal(first.status,200);assert.equal(second.status,200);
 const chosen=await first.json();
 assert.equal((await second.json()).id,chosen.id);
 assert.equal(raw.prepare("SELECT count(*) n FROM introduction_requests").get().n,1);
 assert.equal((await run(decide,{id:chosen.id,decision:"accept"},as(12))).status,409);
 assert.equal((await run(decide,{id:chosen.id,decision:"accept"},as(10))).status,409);
 const acceptance=await run(decide,{id:chosen.id,decision:"accept"},host);
 assert.equal(acceptance.status,200);
 assert.deepEqual(await acceptance.json(),{ok:true,state:"both_accepted",paymentEnabled:false,contactShared:false});
 assert.equal((await (await run(list,undefined,as(12))).json()).requests.length,0);
 assert.equal(raw.prepare("SELECT count(*) n FROM sqlite_master WHERE name='staged_founder_roles'").get().n,0);
 assert.equal(raw.prepare("SELECT count(*) n FROM purchases").get().n,0);
 assert.equal(raw.prepare("SELECT count(*) n FROM ledger_entries WHERE source NOT IN ('search','monthly_search')").get().n,0);
});

test("pausing free availability hides existing search results and prevents new invitations even with a legacy reserve",async t=>{
 const {raw,env,run,as,browser,create,profile,oldReserve}=boot();
 t.after(()=>raw.close());
 const sender=randomUUID(),target=randomUUID();
 create(sender,"10");create(target,"11");profile(target);oldReserve(target);
 const host=await browser(11);
 const scan={intent:"friends",city:"Lagos",minAge:18,maxAge:60};
 const q={"idempotency-key":randomUUID(),...as(10)};
 assert.equal((await run(toggle,{action:"start"},as(11))).status,200);
 assert.equal((await (await run(discover,scan,q)).json()).matches.length,1);
 assert.equal((await run(toggle,{action:"pause"},{...host,origin:"https://other.example"})).status,403);
 assert.equal((await run(toggle,{action:"pause"},host)).status,200);
 assert.equal((await (await run(status,undefined,as(11))).json()).available,false);
 const replay=await (await run(discover,scan,q)).json();
 assert.deepEqual(replay.matches,[]);assert.equal(replay.replayed,true);
 assert.equal(raw.prepare("SELECT balance FROM wallets WHERE member_id=? AND kind='search'").get(sender).balance,95);
 assert.equal((await run(invite,{intent:"friends",recipientId:target},as(10))).status,404);
 env.FREE_AVAILABILITY_ENABLED="false";
 assert.equal((await run(status,undefined,host)).status,404);
 assert.equal((await (await run(discover,scan,{"idempotency-key":randomUUID(),...as(10)})).json()).matches.length,1);
});

test("a verified email-only website session can set availability but an unverified or mismatched session cannot",async t=>{
 const {raw,env,run,profile}=boot();
 t.after(()=>raw.close());
 Object.assign(env,{EMAIL_SIGNIN_ENABLED:"true",EMORVA_AUTH_URL:"https://fixture.supabase.co",EMORVA_AUTH_PUBLISHABLE_KEY:"sb_publishable_test"});
 const user={id:"a6c1d27b-2c12-4c26-a77e-50bb29094e89",email_confirmed_at:"2026-01-02"};
 const cookie=emailCookie(await emailSession(env,user,{enroll:true})).split(";")[0];
 const memberId=raw.prepare("SELECT member_id id FROM email_member_identities").get().id;
 profile(memberId);
 assert.equal((await run(toggle,{action:"start"},{cookie})).status,403);
 raw.prepare("UPDATE members SET status='active',adult_assurance_status='passed' WHERE id=?").run(memberId);
 assert.equal((await run(toggle,{action:"start"},{cookie,authorization:"tma invalid"})).status,401);
 assert.equal((await run(toggle,{action:"start"},{cookie})).status,200);
 assert.deepEqual({...raw.prepare("SELECT member_id FROM member_free_availability").get()},{member_id:memberId});
 assert.equal(raw.prepare("SELECT telegram_user_id FROM members WHERE id=?").get(memberId).telegram_user_id,null);
 raw.prepare("UPDATE member_profiles SET visibility='hidden' WHERE member_id=?").run(memberId);
 assert.equal((await (await run(status,undefined,{cookie})).json()).available,false);
});

test("a member found in discovery can receive an invitation after signing up by email",async t=>{
 const {raw,env,run,profile,create,as}=boot();
 t.after(()=>raw.close());
 Object.assign(env,{EMAIL_SIGNIN_ENABLED:"true",EMORVA_AUTH_URL:"https://fixture.supabase.co",EMORVA_AUTH_PUBLISHABLE_KEY:"sb_publishable_test"});
 const user={id:"bb31823d-a97b-479c-b307-0d63806e99d9",email_confirmed_at:"2026-01-02"};
 const cookie=emailCookie(await emailSession(env,user,{enroll:true})).split(";")[0];
 const emailId=raw.prepare("SELECT member_id FROM email_member_identities").get().member_id;
 assert.equal(emailId,"email:"+user.id);
 const finder=randomUUID();
 create(finder,"29");profile(emailId);
 assert.equal((await run(toggle,{action:"start"},{cookie})).status,403);
 const interest={intent:"friends",recipientId:emailId};
 assert.equal((await run(invite,interest,as(29))).status,404);
 raw.prepare("UPDATE members SET status='active',adult_assurance_status='passed' WHERE id=?").run(emailId);
 assert.equal((await run(toggle,{action:"start"},{cookie})).status,200);
 const read=await run(discover,{intent:"friends",city:"Lagos",minAge:18,maxAge:60},{...as(29),"idempotency-key":randomUUID()});
 assert.equal((await read.json()).matches[0].id,emailId);
 assert.equal((await run(invite,{...interest,recipientId:"email:bad-value"},as(29))).status,400);
 assert.equal((await run(invite,{...interest,recipientId:[emailId]},as(29))).status,400);
 const invited=await run(invite,interest,as(29));
 assert.equal(invited.status,200);
 const request=await invited.json();
 const inbox=await (await run(list,undefined,{cookie})).json();
 assert.equal(inbox.requests[0].id,request.id);
 assert.equal(inbox.requests[0].direction,"received");
 assert.equal((await run(decide,{id:request.id,decision:"accept"},{cookie})).status,200);
});

test("members find an available profile, exchange Telegram albums privately, and settle both website fees together",async t=>{
 const {raw,env,run,as,browser,create,profile}=boot();
 t.after(()=>raw.close());
 for(const f of ["staged/agent-credit-ledger","staged/agent-applications",
  "staged/web-credit-spending","staged/website-paid-workflow","staged/operations-roles",
  "staged/website-credit-recovery","staged/telegram-media-consent","staged/member-blocking",
  "staged/telegram-profile-album","staged/website-two-payer-checkout"]){
  raw.exec(readFileSync(new URL("../database/"+f+".sql",import.meta.url),"utf8"));
 }
 const {onRequestPost:webhook}=await import("../functions/api/telegram/webhook.js");
 const {onRequestPost:checkout}=await import("../functions/api/website-checkout.js");
 const {onRequestGet:receipt}=await import("../functions/api/connection-receipt.js");
 Object.assign(env,{TELEGRAM_WEBHOOK_SECRET:"fixture-signature",TELEGRAM_PROFILE_ALBUM_ENABLED:"true",
  WEBSITE_TWO_PAYER_CHECKOUT_ENABLED:"true",WEBSITE_CONNECTIONS_ENABLED:"true",WEBSITE_CHECKOUT_ENABLED:"true",
  WEBSITE_CREDIT_RECEIPTS_ENABLED:"true",MEMBER_BLOCKING_GUARDS_REQUIRED:"true",WEBSITE_CONNECTION_PRICES:{fwb:5000}});
 const finder=randomUUID(),available=randomUUID(),founder=randomUUID(),agent=randomUUID(),other=randomUUID();
 for(const [id,tg] of [[finder,"10"],[available,"11"],[founder,null],[agent,null],[other,"12"]])create(id,tg);
 for(const id of [finder,available]){
  profile(id);
  raw.prepare("UPDATE member_intents SET intent_id='fwb' WHERE member_id=?").run(id);
  raw.prepare("UPDATE member_profiles SET city='Abeokuta',state_region='Ogun State',area='Lafenwa' WHERE member_id=?").run(id);
  raw.prepare("INSERT INTO staged_website_notification_optins(member_id) VALUES(?)").run(id);
 }
 raw.prepare("INSERT INTO staged_founder_roles(member_id) VALUES(?)").run(founder);
 raw.prepare("INSERT INTO referral_credit_agents(agent_id,referral_code) VALUES(?,'fixture-referral-only-123456789')").run(agent);
 raw.prepare("INSERT INTO referral_credit_lots(id,agent_id,founder_id,receipt_reference,received_kobo,issued_units) VALUES('lot',?,?,'FIXTURE',10000,30000)").run(agent,founder);
 for(const [id,label] of [[finder,"first"],[available,"second"]]){
  raw.prepare("INSERT INTO referral_credit_members(member_id,agent_id) VALUES(?,?)").run(id,agent);
  raw.prepare("INSERT INTO referral_credit_allocations(id,lot_id,agent_id,recipient_id,sale_reference,units) VALUES(?,'lot',?,?,?,6000)").run(label,agent,id,label);
 }
 const delivery=[];
 t.mock.method(globalThis,"fetch",async (url,options)=>{
  assert.equal(new URL(url).origin,"https://api.telegram.org");
  const method=new URL(url).pathname.split("/").at(-1);
  if(method!=="sendMessage")delivery.push([method,JSON.parse(options.body)]);
  return Response.json({ok:true});
 });
 const update=(sender,message_id,detail)=>webhook({env,request:new Request(origin+"/api/telegram/webhook",{
  method:"POST",headers:{"content-type":"application/json","X-Telegram-Bot-Api-Secret-Token":env.TELEGRAM_WEBHOOK_SECRET},
  body:JSON.stringify({message:{message_id,chat:{type:"private",id:sender},from:{id:sender},...detail}}),
 })});
 for(const [sender,badge] of [[10,"finder"],[11,"available"]]){
  assert.equal((await update(sender,2,{photo:[{file_id:badge,file_unique_id:badge+"-unique",file_size:500}]})).status,200);
  assert.equal((await update(sender,3,{text:"/sharealbum"})).status,200);
 }
 const actor=await browser(10),peer=await browser(11),outsider=await browser(12);
 assert.equal((await update(11,4,{text:"/available"})).status,200);
 const find=await run(discover,{intent:"fwb",state:"Ogun",area:"Lafenwa",minAge:18,maxAge:60},{...actor,"idempotency-key":randomUUID()});
 const found=await find.json();
 assert.deepEqual(found.matches.map(x=>x.id),[available]);assert.equal(found.creditsUsed,5);
 const interest={recipientId:available,intent:"fwb"};
 const response=await run(invite,interest,actor);assert.equal(response.status,200);
 const {id}=await response.json();
 assert.deepEqual(delivery,[],"An invitation cannot deliver private media");
 assert.equal((await run(invite,interest,actor)).status,200);
 assert.equal(delivery.length,0);
 assert.equal((await run(decide,{id,decision:"accept"},outsider)).status,409);
 assert.equal((await run(decide,{id,decision:"accept"},peer)).status,200);
 assert.deepEqual(delivery,[],"Acceptance does not deliver an album");
 assert.equal((await (await run(list,undefined,peer)).json()).requests[0].checkoutMode,"two_payer");
 assert.equal((await run(checkout,{action:"quote",connectionId:id},outsider)).status,404);
 assert.equal((await run(checkout,{action:"quote",connectionId:id},as(10))).status,401);
 const quote=async auth=>{
  const result=await run(checkout,{action:"quote",connectionId:id},auth);
  assert.equal(result.status,200);
  return result.json();
 };
 const a=await quote(actor),b=await quote(peer);
 assert.deepEqual([a.role,a.units,b.role,b.units],["finder",5000,"available_member",4000]);
 const settle=(auth,quoteId)=>run(checkout,{action:"settle",connectionId:id,quoteId,confirmed:true},auth);
 const first=await settle(actor,a.quoteId);assert.equal(first.status,200);assert.equal((await first.json()).state,"awaiting_peer");
 assert.equal(raw.prepare("SELECT state FROM introduction_requests WHERE id=?").get(id).state,"pending_payment");
 assert.deepEqual(delivery,[],"One confirmation cannot release either album");
 const second=await settle(peer,b.quoteId);assert.equal(second.status,200);
 const settled=await second.json();assert.equal(settled.state,"completed");assert.equal(settled.receipt.units,4000);
 assert.deepEqual(delivery.sort((a,b)=>a[1].chat_id.localeCompare(b[1].chat_id)),[
  ["sendPhoto",{chat_id:"10",photo:"available",protect_content:true}],
  ["sendPhoto",{chat_id:"11",photo:"finder",protect_content:true}]
 ]);
 const get=auth=>receipt({env,request:new Request(origin+"/api/connection-receipt?id="+id,{headers:auth})});
 const charged=await (await get(actor)).json();
 assert.equal(charged.state,"charged");assert.equal(charged.receipt.units,5000);assert.notEqual(charged.receipt.id,settled.receipt.id);
 assert.equal((await (await settle(peer,b.quoteId)).json()).receipt.id,settled.receipt.id);
 assert.equal(delivery.length,2,"A payment replay must not resend private files");
 assert.equal(raw.prepare("SELECT state FROM introduction_requests WHERE id=?").get(id).state,"completed");
 assert.equal(raw.prepare("SELECT count(*) AS n FROM introduction_contact_consents").get().n,0);
});

test("the authenticated profile saves a canonical state and LGA without changing the exact area",async t=>{
 const {raw,run,create,browser}=boot();t.after(()=>raw.close());
 const member=randomUUID();create(member,"73");
 const auth=await browser(73);
 const fields={name:"Fixture",age:29,city:"",stateRegion:"Ogun State",localGovernment:"Obafemi-Owode",area:"Owode",intents:["friends"],discoverable:true};
 assert.equal((await run(saveProfile,{...fields,localGovernment:"Agege"},auth)).status,400);
 assert.equal((await run(saveProfile,fields,auth)).status,200);
 const result=await (await run(readProfile,undefined,auth)).json();
 assert.deepEqual([result.profile.state_region,result.profile.local_government,result.profile.area,result.profile.city],["Ogun","Obafemi Owode","Owode","Ogun"]);
 const noResult=await run(discover,{intent:"friends",state:"Ogun",lga:"Agege",minAge:18,maxAge:60},{...auth,"idempotency-key":randomUUID()});
 assert.equal(noResult.status,400);
});

test("pending agent can save all available interests privately, with invalid interests and publication gates enforced",async t=>{
 const {raw,env,run,create,browser}=boot();t.after(()=>raw.close());
 const member=randomUUID();create(member,"74");
 raw.prepare("UPDATE members SET status='pending',adult_assurance_status='unverified' WHERE id=?").run(member);
 const auth=await browser(74);
 const fields={name:"Fixture Agent",age:28,gender:"male",city:"Lagos",stateRegion:"",localGovernment:"",area:"",bio:"Synthetic agent profile",intents:["friends","activity","study","gaming","casual","serious","private","marriage","fwb","noncommercial","sfmate","jog","gym","travel","event","creator"],discoverable:true};
 assert.equal((await run(saveProfile,{...fields,intents:[...fields.intents,"not-a-real-interest"]},auth)).status,400);
 assert.equal(raw.prepare("SELECT COUNT(*) n FROM member_profiles WHERE member_id=?").get(member).n,0);
 const saved=await run(saveProfile,fields,auth);assert.equal(saved.status,200);
 assert.deepEqual(await saved.json(),{ok:true,discoverable:false,needsAgeAssurance:true});
 const result=await(await run(readProfile,undefined,auth)).json();
 assert.equal(result.profile.visibility,"hidden");assert.equal(result.intents.length,16);assert.deepEqual(new Set(result.intents),new Set(fields.intents));assert.equal(result.ageAssurance,"unverified");
});

test("Telegram onboarding assigns the active agent at first authenticated access only",async t=>{
 const {raw,env,run,create,as}=boot();
 t.after(()=>raw.close());
 for(const f of ["staged/agent-credit-ledger.sql","staged/agent-applications.sql"])
  raw.exec(readFileSync(new URL("../database/"+f,import.meta.url),"utf8"));
 Object.assign(env,{WEBSITE_AGENT_WORKSPACE_ENABLED:"true",TELEGRAM_PUBLIC_SIGNUP_ENABLED:"true"});
 raw.exec(`INSERT INTO members(id,status) VALUES ('agent-a','active'),('agent-b','active'),('founder','active');
 INSERT INTO staged_founder_roles(member_id) VALUES ('founder');
 INSERT INTO staged_agent_applications(member_id,display_name) VALUES ('agent-a','Agent A'),('agent-b','Agent B');
 UPDATE staged_agent_applications SET state='approved',referral_code='agent-a-onboarding-code',decided_by='founder',decided_at=datetime('now') WHERE member_id='agent-a';
 UPDATE staged_agent_applications SET state='approved',referral_code='agent-b-onboarding-code',decided_by='founder',decided_at=datetime('now') WHERE member_id='agent-b';`);
 const use=(id,onboarding)=>run(readProfile,undefined,{...as(id),"X-Emorva-Onboarding":onboarding});
 const lookup=raw.prepare("SELECT r.agent_id FROM referral_credit_members r JOIN members m ON m.id=r.member_id WHERE m.telegram_user_id=?");
 const result=await use(90,"agent-a-onboarding-code");assert.equal(result.status,200);
 assert.equal(lookup.get("90")?.agent_id,"agent-a");assert.equal((await result.json()).ageAssurance,"unverified");
 assert.equal((await use(90,"agent-b-onboarding-code")).status,200);assert.equal(lookup.get("90")?.agent_id,"agent-a");
 create(randomUUID(),"91");
 assert.equal((await use(91,"agent-b-onboarding-code")).status,200);assert.equal(lookup.get("91"),undefined);
 raw.exec("UPDATE referral_credit_agents SET state='suspended' WHERE agent_id='agent-b'");
 assert.equal((await use(92,"agent-b-onboarding-code")).status,200);assert.equal(lookup.get("92"),undefined);
});

test("own-agent search isolates opted-in adults, does not disclose agent IDs, and binds receipts to the pool",async t=>{
 const {raw,run,as,create,profile}=boot();t.after(()=>raw.close());
 raw.exec(readFileSync(new URL("../database/staged/agent-credit-ledger.sql",import.meta.url),"utf8"));
 for(const [id,tg] of [["viewer","10"],["same","11"],["different","12"],["guest","13"],["paused","14"],["underage","15"],["agent-a",null],["agent-b",null]])create(id,tg);
 for(const id of ["same","different","guest","paused","underage"])profile(id);
 raw.exec("INSERT INTO referral_credit_agents(agent_id,referral_code) VALUES ('agent-a','test-agent-a-aaaaaaaaaaaa'),('agent-b','test-agent-b-bbbbbbbbbbbb'); INSERT INTO referral_credit_members(member_id,agent_id) VALUES ('viewer','agent-a'),('same','agent-a'),('different','agent-b'),('paused','agent-a'),('underage','agent-a');");
 assert.equal((await run(toggle,{action:"pause"},as(14))).status,200);
 for(const tg of [11,12,13,15])assert.equal((await run(toggle,{action:"start"},as(tg))).status,200);
 raw.exec("UPDATE members SET adult_assurance_status='failed' WHERE id='underage'");
 const args={intent:"friends",city:"Lagos",minAge:18,maxAge:60};
 const q={"idempotency-key":randomUUID(),...as(10)};
 const query=(pool,auth=q,extra={})=>run(discover,{...args,...extra,pool},auth);
 const own=await (await query("own_agent",q,{agentId:"agent-b",city:""})).json();
 assert.deepEqual(own.matches.map(x=>x.id),["same"]);
 assert.equal(own.creditsUsed,5);
 assert.deepEqual(Object.keys(own.matches[0]).sort(),["age","bio","city","id","identityStatus","name"]);
 assert.doesNotMatch(JSON.stringify(own),/agent-a|agent-b/);
 assert.equal((await query("explore")).status,409);
 assert.equal((await query("bogus")).status,400);
 const ownReplay=await (await query("own_agent")).json();
 assert.equal(ownReplay.replayed,true);
 assert.equal(raw.prepare("SELECT balance FROM wallets WHERE member_id='viewer' AND kind='search'").get().balance,95);
 const widerKey={...q,"idempotency-key":randomUUID()};
 const wide=await (await query("explore",widerKey)).json();
 assert.deepEqual(wide.matches.map(x=>x.id).sort(),["different","guest","same"]);
 assert.equal(wide.creditsUsed,5);
 assert.equal((await query("own_agent",widerKey)).status,409);
 const unmatched=await (await query("own_agent",{"idempotency-key":randomUUID(),...as(13)})).json();
 assert.deepEqual(unmatched.matches,[]);
 assert.equal(unmatched.creditsUsed,0);
 assert.equal(raw.prepare("SELECT balance FROM wallets WHERE member_id='guest' AND kind='search'").get().balance,100);
 const wrongCity=await (await query("own_agent",{...q,"idempotency-key":randomUUID()},{city:"Abuja"})).json();
 assert.deepEqual(wrongCity.matches,[]);
 assert.equal(wrongCity.creditsUsed,0);
 assert.equal(raw.prepare("SELECT balance FROM wallets WHERE member_id='viewer' AND kind='search'").get().balance,90);
 assert.equal((await run(toggle,{action:"pause"},as(11))).status,200);
 assert.deepEqual((await (await query("own_agent")).json()).matches,[]);
 assert.equal((await run(toggle,{action:"start"},as(11))).status,200);
 raw.exec("UPDATE referral_credit_agents SET state='suspended' WHERE agent_id='agent-a'");
 assert.deepEqual((await (await query("own_agent")).json()).matches,[]);
 assert.equal(raw.prepare("SELECT balance FROM wallets WHERE member_id='viewer' AND kind='search'").get().balance,90);
 assert.equal((await query("own_agent",{"idempotency-key":randomUUID(),...as(15)})).status,403);
});

test("own-agent search on installations without referral tables never silently widens",async t=>{
 const {raw,run,as,create,profile}=boot();t.after(()=>raw.close());
 create("viewer","10");create("candidate","11");profile("candidate");
 assert.equal((await run(toggle,{action:"start"},as(11))).status,200);
 const args={intent:"friends",city:"Lagos",minAge:18,maxAge:60};
 const q={"idempotency-key":randomUUID(),...as(10)};
 const own=await (await run(discover,{...args,pool:"own_agent"},q)).json();
 assert.deepEqual(own.matches,[]);assert.equal(own.creditsUsed,0);
 const wide=await (await run(discover,args,{...q,"idempotency-key":randomUUID()})).json();
 assert.deepEqual(wide.matches.map(x=>x.id),["candidate"]);assert.equal(wide.creditsUsed,5);
});

test("nationwide browse respects private, paused, blocked and unverified accounts",async t=>{
 const {raw,env,create,profile,run,as}=boot();t.after(()=>raw.close());
 raw.exec("CREATE TABLE member_block_pairs(member_a TEXT,member_b TEXT);INSERT INTO member_block_pairs VALUES('viewer','blocked')");
 Object.assign(env,{EMORVA_DIRECT_CONNECTIONS_ENABLED:'true',MEMBER_BLOCKING_GUARDS_REQUIRED:'true'});
 for(const [i,id] of ["viewer","shown","hidden","paused","blocked","pending"].entries()){create(id,String(10+i));profile(id)}
 raw.exec("UPDATE member_profiles SET visibility='hidden' WHERE member_id='hidden'; UPDATE members SET adult_assurance_status='unverified' WHERE id='pending'; DELETE FROM member_free_availability WHERE member_id='paused';UPDATE member_profiles SET state_region='Lagos' WHERE member_id='shown'");
 const browse=async (filter={})=>(await run(discover,{browse:true,...filter},as(10))).json();
 assert.deepEqual((await browse()).profiles,[{name:"Synthetic Member",age:30,city:"Lagos"}]);
 assert.equal((await browse({state:"Lagos"})).profiles.length,1);
 assert.equal((await browse({city:"Ibadan"})).profiles.length,0);
 assert.equal((await run(discover,{browse:true},as(15))).status,403);
 assert.equal(raw.prepare("SELECT count(*) n FROM search_requests").get().n,0);
});
