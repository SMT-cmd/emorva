import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {binding} from "./helpers/d1-sqlite.js";
import {createCrownSchedule,selectCrownVotingStart,readCrownSchedule,crownVotingWindow,crownContestantReady,minimumOnboardingMs} from "../functions/_lib/crown-onboarding-schedule.js";
import {declareCrownWoman,crownAgeStage} from "../functions/_lib/crown-eligibility.js";
import {CROWN_ORIGIN,crownRules} from "../functions/_lib/crown-build-wave.js";
import {startDirectCrownOrder,receiveCrownPaystackEvent} from "../functions/_lib/crown-paystack.js";
const open=Date.parse("2027-02-01T00:00:00+01:00"),start=open+minimumOnboardingMs,close=start+86400000;
const round={id:"future-round-2027",opens_ms:open,closes_ms:close};
const rules=[
 "Contestant onboarding opens: "+new Date(open).toISOString()+".",
 "Entries and voting close: "+new Date(close).toISOString()+" (exclusive).",
 "Voting start will be announced separately after at least 72 hours of free onboarding. Registration remains open through closing.",
 "Voting price: NGN 50.00 per vote; 2 to 1,000 whole votes per checkout.",
 "Contest qualification: 1500 confirmed on-time votes.",
 "Organizer-funded fixed prize: NGN 100000.00."
].join("\n");
const digest=createHash("sha256").update(rules).digest("hex");
const body={id:round.id,opensMs:open,closesMs:close,rules,confirmSchedule:true};
const purchaseId="c1fa1d17-faae-4be0-9d2f-53955db25c1c",ref="crown-direct-"+purchaseId;
function fixture(t){
 const raw=new DatabaseSync(":memory:");t.after(()=>raw.close());
 for(const f of ["crown-build-wave-live.sql","crown-direct-paystack.sql","crown-onboarding-schedule.sql"])
  raw.exec(readFileSync(new URL("../database/staged/"+f,import.meta.url),"utf8"));
 const db=binding(raw),env={CROWN_BUILD_WAVE_DB:db,CROWN_PAYMENT_ROUTE:"paystack-direct",
 CROWN_SCHEDULE_SCHEMA:"ready",CROWN_SCHEDULE_ENABLED:"approved",CROWN_SCHEDULED_ROUND_ID:round.id,CROWN_SCHEDULED_RULES_SHA256:digest,
 CROWN_SCHEDULED_OWNER_RULES:"approved",CROWN_SCHEDULED_PRIZE_FUNDED:"approved",CROWN_SCHEDULED_PAID_PROVIDER_APPROVAL:"approved",EMORVA_PAYSTACK_MERCHANT_ID:"2159180",EMORVA_PAYSTACK_SECRET_KEY:"sk_live_fixture-only-never-real-payment",EMORVA_PAYSTACK_ENABLED:"approved",
 CROWN_DIRECT_PAYSTACK_SCHEMA:"ready",CROWN_DIRECT_PAYSTACK_PUBLIC:"approved",CROWN_DIRECT_PAYSTACK_OWNER_RULES:"approved",
 CROWN_DIRECT_PAYSTACK_PRIZE_FUNDED:"approved",CROWN_DIRECT_PAYSTACK_COLLECTION:"approved",CROWN_DIRECT_PAYSTACK_PROVIDER_APPROVAL:"approved",
 CROWN_DIRECT_PAYSTACK_RISK_OPERATIONS:"approved",CROWN_DIRECT_PAYSTACK_EMAIL_SECRET:"fixture-email-secret-never-real-12345"};
 const create=(changes={})=>createCrownSchedule({db,env,actor:"founder",body,now:open-1000,...changes});
 const select=(votingOpensMs=start,changes={})=>selectCrownVotingStart({db,env,actor:"founder",round,body:{confirmVotingStart:true,votingOpensMs},now:open,...changes});
 const seed=()=>{raw.prepare("INSERT INTO crown_entries VALUES(?,?,?,?,?,?,?,NULL)").run(round.id,"entrant","entry-member","Contestant","fixture.jpg",open,open);
 raw.prepare("INSERT INTO crown_direct_entry_consents VALUES(?,?,?,?)").run(round.id,"entrant",digest,open)};
 const buyer={id:"buyer",status:"active",adult_assurance_status:"passed"},orderBody={slug:"entrant",votes:2,purchaseId,email:"fixture@example.test",voterTermsVersion:"guest-18-v1",adultConfirmed:true,acceptRules:true,rulesDigest:digest};
 let calls=0;
 const buy=(now,changes={})=>startDirectCrownOrder({env,origin:CROWN_ORIGIN,round,member:buyer,body:orderBody,now,
  fetcher:async()=>{calls++;return Response.json({status:true,data:{reference:ref,authorization_url:"https://checkout.paystack.com/fixture-payment"}})},...changes});
 return {raw,db,env,create,select,seed,buy,calls:()=>calls};
}
test("future onboarding starts only from exact founder-selected published rules and never overwrites an overlapping legacy contest",async t=>{
 const f=fixture(t);
 await assert.rejects(f.create({actor:null}),/unavailable/);
 await assert.rejects(f.create({env:{...f.env,CROWN_SCHEDULED_PRIZE_FUNDED:undefined}}),/unavailable/);
 await assert.rejects(f.create({env:{...f.env,CROWN_SCHEDULED_OWNER_RULES:undefined}}),/unavailable/);
 await assert.rejects(f.create({body:{...body,rules:rules+"\nchanged"}}),/approved/);
 f.raw.prepare("INSERT INTO crown_rounds VALUES(?,?,?,1)").run("christmas-2026",open-10000,open+1000);
 await assert.rejects(f.create(),/overlaps/);
 assert.equal(f.raw.prepare("SELECT COUNT(*) n FROM crown_onboarding_schedule").get().n,0);
 f.raw.exec("UPDATE crown_rounds SET enabled=0 WHERE id='christmas-2026'");
 await f.create();
 assert.deepEqual(await crownRules(f.db,round,f.env,open),{content:rules,digest});
 assert.equal((await readCrownSchedule(f.db,f.env,round)).voting_opens_ms,null);
 assert.equal((await crownVotingWindow(f.db,f.env,round,start)).open,false);
 await assert.rejects(f.create(),/already exists/);
 assert.equal(f.raw.prepare("SELECT COUNT(*) n FROM crown_rounds").get().n,2);
});
test("voting date is unannounced until explicit selection after onboarding starts, at least 72 hours later; cannot reschedule",async t=>{
 const f=fixture(t);await f.create();
 await assert.rejects(f.select(start,{now:open-1}),/72 hours/);
 await assert.rejects(f.select(start-1),/72 hours/);
 await assert.rejects(f.select(close),/72 hours/);
 await assert.rejects(f.select(start,{env:{...f.env,CROWN_SCHEDULED_PAID_PROVIDER_APPROVAL:undefined}}),/approval/);
 await f.select();
 assert.equal((await crownVotingWindow(f.db,f.env,round,start-1)).open,false);
 assert.equal((await crownVotingWindow(f.db,f.env,round,start)).open,true);
 assert.equal((await crownVotingWindow(f.db,f.env,round,close)).open,false);
 await assert.rejects(f.select(start+1000),/already selected/);
 assert.throws(()=>f.raw.exec("UPDATE crown_onboarding_schedule SET voting_opens_ms=NULL"),/immutable|constraint/);
});
test("checkout cannot reach provider during onboarding or before exact campaign approval; verified payment window begins at announced voting date",async t=>{
 const f=fixture(t);await f.create();f.seed();
 await assert.rejects(f.buy(start),/not opened/);assert.equal(f.calls(),0);
 await f.select();
 await assert.rejects(f.buy(start-1),/not opened/);assert.equal(f.calls(),0);
 await assert.rejects(f.buy(start,{env:{...f.env,CROWN_SCHEDULED_PAID_PROVIDER_APPROVAL:undefined}}),/not opened/);
 assert.equal(f.calls(),0);
 await f.buy(start);assert.equal(f.calls(),1);
 const row=f.raw.prepare("SELECT opens_ms FROM crown_live_orders").get();
 assert.equal(row.opens_ms,start);
 await assert.rejects(receiveCrownPaystackEvent({env:f.env,event:{event:"charge.success",data:{reference:ref,id:12345}},now:start+1000,fetcher:async()=>Response.json({status:true,data:{reference:ref,id:12345,status:"success",domain:"live",currency:"NGN",amount:10000,fees:100,paid_at:new Date(start-1).toISOString()}})}),/confirmed/);
 assert.notEqual(f.raw.prepare("SELECT state FROM crown_live_orders").get().state,"success");
 assert.equal(f.raw.prepare("SELECT votes FROM crown_live_results").get().votes,0);
});
test("Crown uses the adult check without requiring a dating profile, a linked chat or a private album",async t=>{
 const raw=new DatabaseSync(":memory:");t.after(()=>raw.close());
 raw.exec("CREATE TABLE members(id TEXT PRIMARY KEY,status TEXT);CREATE TABLE member_profiles(member_id TEXT,gender TEXT,age_years INTEGER,public_name TEXT,city TEXT); INSERT INTO members VALUES('member','active');");
 raw.exec(readFileSync(new URL("../database/staged/crown-eligibility-declarations.sql",import.meta.url),"utf8"));
 const env={DB:binding(raw)},m={id:"member",status:"active",adult_assurance_status:"passed"};
 assert.deepEqual(await crownContestantReady(env,null),{ready:false,next:"signup"});
 assert.equal((await crownContestantReady(env,m)).next,"profile");
 raw.exec("INSERT INTO member_profiles VALUES('member',NULL,22,NULL,NULL)");
 assert.equal((await crownContestantReady(env,{...m,status:"pending"})).ready,false);
 assert.equal((await crownContestantReady(env,{...m,adult_assurance_status:"failed"})).next,"age");
 assert.equal((await crownContestantReady(env,m)).next,"eligibility");
 await assert.rejects(declareCrownWoman(env,m.id,false),/Confirm/);
 await declareCrownWoman(env,m.id,true);
 assert.equal(raw.prepare("SELECT gender FROM member_profiles").get().gender,null);
 assert.equal((await crownContestantReady(env,m)).ready,true);
 raw.exec("UPDATE member_profiles SET gender='nonbinary'");
 assert.equal((await crownContestantReady(env,m)).next,"supporter");
 raw.exec("UPDATE member_profiles SET gender='male'");
 await assert.rejects(declareCrownWoman(env,m.id,true),/conflict/);
 assert.equal((await crownContestantReady(env,m)).next,"supporter");
 assert.equal((await crownContestantReady(env,m)).verified,true);
});

test("compact schedule config preserves exact digest gates and explicit disabled override",async t=>{
 const f=fixture(t),env={...f.env},bundle={};
 for(const key of Object.keys(env).filter(k=>k.startsWith("CROWN_SCHEDULE"))){bundle[key]=env[key];delete env[key];}
 env.CROWN_SCHEDULE_CONFIG=JSON.stringify(bundle);
 await assert.rejects(f.create({env:{...env,CROWN_SCHEDULE_CONFIG:'{"unknown":"approved"}'}}),/unavailable/);
 await assert.rejects(f.create({env:{...env,CROWN_SCHEDULED_OWNER_RULES:"disabled"}}),/unavailable/);
 await f.create({env});
 assert.deepEqual(await crownRules(f.db,round,env,open),{content:rules,digest});
 await assert.rejects(f.select(start,{env:{...env,CROWN_SCHEDULED_PAID_PROVIDER_APPROVAL:"disabled"}}),/approval/);
 await f.select(start,{env});
 assert.equal((await crownVotingWindow(f.db,{...env,CROWN_SCHEDULED_PAID_PROVIDER_APPROVAL:"disabled"},round,start)).open,false);
 assert.equal((await crownVotingWindow(f.db,env,round,start)).open,true);
});

test("pending age-unverified contestant is visible only in authenticated Founder review",async t=>{
 const f=fixture(t);await f.create();
 t.mock.method(Date,"now",()=>open+1000);
 const raw=new DatabaseSync(":memory:");t.after(()=>raw.close());
 for(const file of ["schema.sql","staged/email-web-session.sql","staged/manual-age.sql"])raw.exec(readFileSync(new URL("../database/"+file,import.meta.url),"utf8"));
 raw.exec("CREATE TABLE staged_founder_roles(member_id TEXT PRIMARY KEY); ALTER TABLE member_profiles ADD COLUMN gender TEXT;");
 const subject="3f81afe7-fc7a-4786-9739-df4e0303f439";
 const env={...f.env,DB:binding(raw),EMAIL_SIGNIN_ENABLED:"true",EMORVA_AUTH_URL:"https://fixture.supabase.co",EMORVA_AUTH_PUBLISHABLE_KEY:"sb_publishable_fixture",FOUNDER_SUPABASE_SIGNIN_ENABLED:"true",FOUNDER_SUPABASE_SUBJECT:subject};
 const {emailCookie,emailSession}=await import("../functions/_lib/email-signin.js");
 const cookie=emailCookie(await emailSession(env,{id:subject,email_confirmed_at:"2026-01-01"},{enroll:true})).split(";")[0];
 raw.prepare("INSERT INTO staged_founder_roles VALUES(?)").run("email:"+subject);
 raw.prepare("INSERT INTO members(id,status) VALUES(?,?)").run("entry-member","pending");
 raw.prepare("INSERT INTO member_profiles(member_id,gender,age_years) VALUES(?,?,?)").run("entry-member","female",22);
 f.raw.prepare("INSERT INTO crown_entries VALUES(?,?,?,?,?,?,NULL,NULL)").run(round.id,"entrant","entry-member","Test Contestant","fixture.jpg",open+100);
 f.raw.prepare("INSERT INTO crown_direct_entry_consents VALUES(?,?,?,?)").run(round.id,"entrant",digest,open+100);
 f.raw.prepare("INSERT INTO crown_photos VALUES(?,?)").run("fixture.jpg",new Uint8Array([255,216,255,217]));
 const {onRequestGet,onRequestPost}=await import("../functions/api/crown.js");
 const get=(suffix="",owner=false)=>onRequestGet({env,request:new Request(CROWN_ORIGIN+"/api/crown"+suffix,{headers:owner?{cookie}:{}})});
 const publicResponse=await get();
 const publicBoard=await publicResponse.json();
 assert.equal(publicResponse.status,200);
 assert.equal(publicBoard.entries.length,0);
 assert.equal(publicBoard.queue,undefined);
 assert.equal((await get("?manage=1")).status,403);
 assert.equal((await get("?photo=fixture.jpg")).status,404);
 const founderResponse=await get("?manage=1",true),board=await founderResponse.json();
 assert.equal(founderResponse.status,200);
 assert.equal(board.admin,true);
 assert.equal(board.queue.length,1);
 assert.equal(board.queue[0].ageReady,false);
 assert.equal(board.queue[0].ageStage,"missing");
 raw.prepare("INSERT INTO manual_age_reviews(id,member_id,age,consent_version,submitted,state) VALUES('test','entry-member',22,'manual-v1',?,'pending')").run(open);
 assert.equal((await (await get("?manage=1",true)).json()).queue[0].ageStage,"pending");
 raw.exec("UPDATE members SET status='active',adult_assurance_status='passed' WHERE id='entry-member'");
 raw.exec("UPDATE member_profiles SET gender='male' WHERE member_id='entry-member'");
 const rejected=(await (await get("?manage=1",true)).json()).queue[0];
 assert.equal(rejected.ageStage,"passed");assert.equal(rejected.eligibility,"conflict");assert.equal(rejected.ageReady,false);
 raw.exec("UPDATE member_profiles SET gender=NULL WHERE member_id='entry-member'");
 const undetermined=(await (await get("?manage=1",true)).json()).queue[0];
 assert.equal(undetermined.ageStage,"passed");assert.equal(undetermined.eligibility,"required");assert.equal(undetermined.ageReady,false);
 raw.exec("UPDATE member_profiles SET gender='female' WHERE member_id='entry-member'");
 assert.equal((await (await get("?manage=1",true)).json()).queue[0].ageReady,true);
 raw.exec("UPDATE members SET status='pending',adult_assurance_status='unverified' WHERE id='entry-member'");
 assert.equal(board.queue[0].member_id,undefined);
 assert.equal(board.entries.length,0);
 assert.equal((await get("?manage=1&photo=fixture.jpg",true)).status,200);
 const approval=await onRequestPost({env,request:new Request(CROWN_ORIGIN+"/api/crown?manage=1",{method:"POST",headers:{cookie,origin:CROWN_ORIGIN,"content-type":"application/json"},body:JSON.stringify({round:round.id,action:"approve",slug:"entrant"})})});
 assert.equal(approval.status,403);
 assert.equal(f.raw.prepare("SELECT approved_ms FROM crown_entries").get().approved_ms,null);
 const agentSubject="efd04a91-ffd5-44ae-9892-8b371b8f5863";
 const agentCookie=emailCookie(await emailSession(env,{id:agentSubject,email_confirmed_at:"2026-01-01"},{enroll:true})).split(";")[0];
 for(const action of ["approve","decline"]){
  const resp=await onRequestPost({env,request:new Request(CROWN_ORIGIN+"/api/crown",{method:"POST",headers:{cookie:agentCookie,origin:CROWN_ORIGIN,"content-type":"application/json"},body:JSON.stringify({round:round.id,action,slug:"entrant",agent:true})})});
  assert.equal(resp.status,403);
 }
 assert.equal(f.raw.prepare("SELECT approved_ms FROM crown_entries").get().approved_ms,null);
 assert.equal(f.raw.prepare("SELECT count(*) n FROM crown_photos").get().n,1);
 assert.equal((await (await get()).json()).entries.length,0);
});

test("new Crown portrait submission is rejected until private adult check passes",async t=>{
 const f=fixture(t);await f.create();t.mock.method(Date,"now",()=>open+1000);
 const raw=new DatabaseSync(":memory:");t.after(()=>raw.close());
 for(const file of ["schema.sql","staged/email-web-session.sql","staged/manual-age.sql","staged/signup-progress.sql"])raw.exec(readFileSync(new URL("../database/"+file,import.meta.url),"utf8"));
 raw.exec("ALTER TABLE member_profiles ADD COLUMN gender TEXT; CREATE TABLE staged_founder_roles(member_id TEXT PRIMARY KEY);");
 const env={...f.env,DB:binding(raw),EMAIL_SIGNIN_ENABLED:"true",EMORVA_AUTH_URL:"https://fixture.supabase.co",EMORVA_AUTH_PUBLISHABLE_KEY:"sb_publishable_fixture"};
 const {emailCookie,emailSession}=await import("../functions/_lib/email-signin.js");
 const subject=crypto.randomUUID(),id="email:"+subject,cookie=emailCookie(await emailSession(env,{id:subject,email_confirmed_at:"2026-01-01"},{enroll:true})).split(";")[0];
 raw.prepare("INSERT INTO member_profiles(member_id,gender,age_years) VALUES(?,'female',25)").run(id);
 const {onRequestPost}=await import("../functions/api/crown.js");
 const enter=()=>onRequestPost({env,request:new Request(CROWN_ORIGIN+"/api/crown",{method:"POST",headers:{cookie,origin:CROWN_ORIGIN,"content-type":"application/json"},body:JSON.stringify({round:round.id,action:"enter",woman18:true,age:25,name:"Fixture Contestant",consent:true,photo:"data:image/jpeg;base64,"+Buffer.from([255,216,255,...Array(150).fill(1),255,217]).toString("base64"),acceptEntryRules:true,rulesDigest:digest})})});
 assert.equal((await enter()).status,403);
 raw.prepare("INSERT INTO manual_age_reviews(id,member_id,age,consent_version,submitted,state) VALUES('fixture-review',?,25,'manual-v1',?,'pending')").run(id,open);
 assert.equal((await enter()).status,403);
 assert.equal(f.raw.prepare("SELECT count(*) n FROM crown_photos").get().n,0);
 raw.prepare("UPDATE manual_age_reviews SET state='passed' WHERE member_id=?").run(id);
 raw.prepare("UPDATE members SET status='active',adult_assurance_status='passed' WHERE id=?").run(id);
 assert.equal((await enter()).status,200);
 assert.equal(f.raw.prepare("SELECT count(*) n FROM crown_photos").get().n,1);
 assert.equal(f.raw.prepare("SELECT approved_ms FROM crown_entries").get().approved_ms,null);
});

test("only a Founder-flagged pending Crown member may replace once, preserving slug, rules and votes",async t=>{
 const f=fixture(t);await f.create();t.mock.method(Date,"now",()=>open+1000);
 const raw=new DatabaseSync(":memory:");t.after(()=>raw.close());
 for(const file of ["schema.sql","staged/email-web-session.sql","staged/manual-age.sql","staged/review-clearance.sql","staged/signup-progress.sql"])raw.exec(readFileSync(new URL("../database/"+file,import.meta.url),"utf8"));
 raw.exec("ALTER TABLE member_profiles ADD COLUMN gender TEXT; CREATE TABLE staged_founder_roles(member_id TEXT PRIMARY KEY); CREATE TABLE staged_agent_applications(member_id,state,display_name);");
 for(const file of ["crown-portrait-positions.sql","crown-portrait-positions-live.sql"])f.raw.exec(readFileSync(new URL("../database/staged/"+file,import.meta.url),"utf8"));
 // A single D1 database serializes transactions; the in-memory binding cannot overlap BEGIN.
 const batch=f.db.batch.bind(f.db);let tail=Promise.resolve();f.db.batch=stmts=>{const result=tail.then(()=>batch(stmts));tail=result.catch(()=>{});return result;};
 const {emailCookie,emailSession}=await import("../functions/_lib/email-signin.js"),founderSubject=crypto.randomUUID();
 const env={...f.env,DB:binding(raw),EMAIL_SIGNIN_ENABLED:"true",EMORVA_AUTH_URL:"https://fixture.supabase.co",EMORVA_AUTH_PUBLISHABLE_KEY:"sb_publishable_fixture",FOUNDER_SUPABASE_SIGNIN_ENABLED:"true",FOUNDER_SUPABASE_SUBJECT:founderSubject};
 const account=async(subject=crypto.randomUUID())=>({id:"email:"+subject,cookie:emailCookie(await emailSession(env,{id:subject,email_confirmed_at:"2026-01-01"},{enroll:true})).split(";")[0]});
 const [founder,member,other]=await Promise.all([account(founderSubject),account(),account()]);
 raw.prepare("INSERT INTO staged_founder_roles VALUES(?)").run(founder.id);
 for(const p of [member,other]){
  raw.prepare("INSERT INTO member_profiles(member_id,gender,age_years) VALUES(?,'female',25)").run(p.id);
  raw.prepare("UPDATE members SET status='active',adult_assurance_status='passed' WHERE id=?").run(p.id);
 }
 const oldBytes=Buffer.from([255,216,255,...Array(150).fill(1),255,217]),newBytes=Buffer.from([255,216,255,...Array(150).fill(2),255,217]);
 f.raw.prepare("INSERT INTO crown_entries VALUES(?,?,?,?,?,?,NULL,NULL)").run(round.id,"entrant",member.id,"Fixture Contestant","old.jpg",open);
 f.raw.prepare("INSERT INTO crown_photos VALUES(?,?)").run("old.jpg",oldBytes);
 f.raw.prepare("INSERT INTO crown_direct_entry_consents VALUES(?,?,?,?)").run(round.id,"entrant",digest,open);
 f.raw.prepare("INSERT INTO crown_live_orders(reference,buyer,round_id,slug,votes,amount_minor,created_ms,paid_ms,opens_ms,closes_ms,email_hash,rules_digest,provider,account,merchant,state) VALUES('fixture','buyer',?,'entrant',2,10000,?,?,?,?,'0000000000000000000000000000000000000000000000000000000000000000',?,'paystack','fixture','fixture','success')").run(round.id,open,open,open,close,digest);
 const {onRequestGet,onRequestPost}=await import("../functions/api/crown.js");
 const get=(p,suffix="")=>onRequestGet({env,request:new Request(CROWN_ORIGIN+"/api/crown"+suffix,{headers:p?{cookie:p.cookie}:{}})});
 const send=(p,body,suffix="")=>onRequestPost({env,request:new Request(CROWN_ORIGIN+"/api/crown"+suffix,{method:"POST",headers:{cookie:p.cookie,origin:CROWN_ORIGIN,"content-type":"application/json"},body:JSON.stringify({round:round.id,slug:"entrant",...body})})});
 const data={action:"replace_portrait",photo:"data:image/jpeg;base64,"+newBytes.toString("base64"),consent:true,focus:{x:50,y:50}};
 assert.equal((await send(member,data)).status,409,"unflagged pending not replaceable");
 raw.prepare("INSERT INTO review_tasks(id,kind,applicant,ref,round,agent,flagged,flag_by) VALUES('flag','crown',?,'entrant',?,'agent',100,?)").run(member.id,round.id,founder.id);
 assert.equal((await (await get(member)).json()).replacementRequired,true);
 assert.equal((await (await get(other)).json()).replacementRequired,undefined);
 assert.equal((await get(founder,"?manage=1&photo=old.jpg")).status,404);
 const queue=(await (await get(founder,"?manage=1")).json()).queue[0];
 assert.equal(queue.replacementRequired,true);assert.equal(queue.photo_key,"");
 assert.equal((await send(founder,{action:"approve"},"?manage=1")).status,409,"cannot publish old flagged portrait");
 assert.equal((await send(other,data)).status,409,"wrong account cannot replace");
 assert.equal((await send(member,{...data,photo:"bad"})).status,400);
 assert.equal((await send(member,{...data,consent:false})).status,400);
 assert.equal((await send(member,{...data,photo:"data:image/jpeg;base64,"+oldBytes.toString("base64")})).status,400,"must choose different image");
 raw.prepare("UPDATE members SET adult_assurance_status='unverified' WHERE id=?").run(member.id);
 assert.equal((await send(member,data)).status,403);
 raw.prepare("UPDATE members SET adult_assurance_status='passed' WHERE id=?").run(member.id);
 f.raw.prepare("UPDATE crown_entries SET withdrawn_ms=?").run(open);
 assert.equal((await send(member,data)).status,409,"withdrawn cannot rejoin");
 f.raw.exec("UPDATE crown_entries SET withdrawn_ms=NULL");
 const pair=await Promise.all([send(member,data),send(member,data)]);
 assert.deepEqual(pair.map(x=>x.status).sort(),[200,409]);
 const entry=f.raw.prepare("SELECT * FROM crown_entries").get();
 assert.equal(entry.slug,"entrant");assert.equal(entry.member_id,member.id);assert.equal(entry.display_name,"Fixture Contestant");assert.equal(entry.approved_ms,null);
 assert.equal(f.raw.prepare("SELECT count(*) n FROM crown_photos").get().n,1);
 assert.equal(f.raw.prepare("SELECT count(*) n FROM crown_photos WHERE photo_key='old.jpg'").get().n,0);
 assert.equal(f.raw.prepare("SELECT rules_digest FROM crown_direct_entry_consents").get().rules_digest,digest);
 assert.equal(f.raw.prepare("SELECT votes FROM crown_live_orders").get().votes,2);
 assert.equal((await get(null,"?photo="+entry.photo_key)).status,404);
 assert.equal((await get(founder,"?manage=1&photo="+entry.photo_key)).status,200);
 assert.equal((await get(founder,"?manage=1&photo=old.jpg")).status,404);
 assert.equal((await (await get(member)).json()).replacementRequired,undefined);
 assert.equal((await send(member,data)).status,409,"one upload per flag");
 assert.equal((await send(founder,{action:"approve",photoKey:"old.jpg"},"?manage=1")).status,409,"stale approval rejected");
 assert.equal((await send(founder,{action:"approve",photoKey:entry.photo_key},"?manage=1")).status,200);
 assert.equal((await get(null,"?photo="+entry.photo_key)).status,200);
 assert.equal(f.raw.prepare("SELECT votes FROM crown_live_orders").get().votes,2);
 assert.equal(raw.prepare("SELECT outcome FROM review_tasks").get().outcome,"approve");
});

test("explicit Founder permit reopens only a selected moderator-declined portrait, never a voluntary withdrawal or payment order",async t=>{
 const f=fixture(t);await f.create();t.mock.method(Date,"now",()=>open+1000);
 const raw=new DatabaseSync(":memory:");t.after(()=>raw.close());
 for(const file of ["schema.sql","staged/email-web-session.sql","staged/manual-age.sql","staged/signup-progress.sql"])raw.exec(readFileSync(new URL("../database/"+file,import.meta.url),"utf8"));
 raw.exec("ALTER TABLE member_profiles ADD COLUMN gender TEXT; CREATE TABLE staged_founder_roles(member_id TEXT PRIMARY KEY);");
 const {emailCookie,emailSession}=await import("../functions/_lib/email-signin.js"),founderSubject=crypto.randomUUID();
 const env={...f.env,DB:binding(raw),EMAIL_SIGNIN_ENABLED:"true",EMORVA_AUTH_URL:"https://fixture.supabase.co",EMORVA_AUTH_PUBLISHABLE_KEY:"sb_publishable_fixture",FOUNDER_SUPABASE_SIGNIN_ENABLED:"true",FOUNDER_SUPABASE_SUBJECT:founderSubject};
 const account=async(subject=crypto.randomUUID())=>({id:"email:"+subject,cookie:emailCookie(await emailSession(env,{id:subject,email_confirmed_at:"2026-01-01"},{enroll:true})).split(";")[0]});
 const [founder,target,other,voluntary,withOrder]=await Promise.all([account(founderSubject),account(),account(),account(),account()]);
 raw.prepare("INSERT INTO staged_founder_roles VALUES(?)").run(founder.id);
 for(const [member,slug,declined] of [[target,"target",true],[other,"other",true],[voluntary,"voluntary",false],[withOrder,"with-order",true]]){
  raw.prepare("INSERT INTO member_profiles(member_id,gender,age_years) VALUES(?,'female',25)").run(member.id);
  raw.prepare("UPDATE members SET status='active',adult_assurance_status='passed' WHERE id=?").run(member.id);
  f.raw.prepare("INSERT INTO crown_entries VALUES(?,?,?,?,?,?,NULL,?)").run(round.id,slug,member.id,"Fixture Contestant",slug+".jpg",open,open+100);
  f.raw.prepare("INSERT INTO crown_direct_entry_consents VALUES(?,?,?,?)").run(round.id,slug,digest,open);
  if(declined)f.raw.prepare("INSERT INTO crown_reviews VALUES(?,'decline',?,?)").run(slug+".jpg",founder.id,open+100);
 }
 f.raw.prepare("INSERT INTO crown_live_orders(reference,buyer,round_id,slug,votes,amount_minor,created_ms,paid_ms,opens_ms,closes_ms,email_hash,rules_digest,provider,account,merchant,state) VALUES('fixture','buyer',?,'with-order',2,10000,?,?,?,?,'0000000000000000000000000000000000000000000000000000000000000000',?,'paystack','fixture','fixture','success')").run(round.id,open,open,open,close,digest);
 const migration=readFileSync(new URL("../database/staged/crown-declined-portrait-permits.sql",import.meta.url),"utf8");
 f.raw.exec(migration);f.raw.exec(migration);
 assert.equal(f.raw.prepare("SELECT count(*) n FROM crown_declined_portrait_permits").get().n,0);
 assert.equal(f.raw.prepare("SELECT count(*) n FROM crown_entries WHERE withdrawn_ms IS NOT NULL").get().n,4);
 const {onRequestGet,onRequestPost}=await import("../functions/api/crown.js");
 const get=(p,suffix="")=>onRequestGet({env,request:new Request(CROWN_ORIGIN+"/api/crown"+suffix,{headers:p?{cookie:p.cookie}:{}})});
 const send=(p,body,suffix="")=>onRequestPost({env,request:new Request(CROWN_ORIGIN+"/api/crown"+suffix,{method:"POST",headers:{cookie:p.cookie,origin:CROWN_ORIGIN,"content-type":"application/json"},body:JSON.stringify({round:round.id,...body})})});
 const photo="data:image/jpeg;base64,"+Buffer.from([255,216,255,...Array(150).fill(2),255,217]).toString("base64");
 const upload={action:"replace_portrait",slug:"target",photo,consent:true};
 const request={action:"request_declined_replacement",slug:"target",confirm:true};
 const list=(await(await get(founder,"?manage=1")).json()).declinedPortraits;
 assert.deepEqual(list.map(x=>[x.slug,x.state]),[["other","available"],["target","available"],["with-order","orders"]]);
 assert.equal((await(await get(target)).json()).replacementRequired,undefined);
 assert.equal((await send(target,upload)).status,409);
 assert.equal((await send(target,request,"?manage=1")).status,403);
 assert.equal((await send(founder,{...request,confirm:false},"?manage=1")).status,400);
 assert.equal((await send(founder,{...request,slug:"voluntary"},"?manage=1")).status,409);
 assert.equal((await send(founder,{...request,slug:"with-order"},"?manage=1")).status,409);
 assert.equal((await send(founder,request,"?manage=1")).status,200);
 assert.equal((await send(founder,request,"?manage=1")).status,409);
 const permit=f.raw.prepare("SELECT * FROM crown_declined_portrait_permits").get();
 assert.equal(permit.requested_by,founder.id);assert.equal(permit.slug,"target");assert.equal(permit.consumed_ms,null);
 assert.equal((await(await get(target)).json()).replacementRequired,true);
 assert.equal((await(await get(other)).json()).replacementRequired,undefined);
 assert.equal((await send(other,upload)).status,409);
 assert.equal((await send(target,{...upload,consent:false})).status,400);
 raw.prepare("UPDATE members SET adult_assurance_status='unverified' WHERE id=?").run(target.id);
 assert.equal((await send(target,upload)).status,403);
 raw.prepare("UPDATE members SET adult_assurance_status='passed' WHERE id=?").run(target.id);
 assert.equal((await send(target,upload)).status,200);
 assert.equal((await send(target,upload)).status,409);
 const entry=f.raw.prepare("SELECT * FROM crown_entries WHERE slug='target'").get();
 assert.equal(entry.member_id,target.id);assert.equal(entry.withdrawn_ms,null);assert.equal(entry.approved_ms,null);
 assert.equal(f.raw.prepare("SELECT decision FROM crown_reviews WHERE photo_key='target.jpg'").get().decision,"decline");
 assert.equal(f.raw.prepare("SELECT consumed_ms FROM crown_declined_portrait_permits").get().consumed_ms,open+1000);
 assert.equal(f.raw.prepare("SELECT count(*) n FROM crown_entries").get().n,4);
 assert.equal((await get(null,"?photo="+entry.photo_key)).status,404);
 assert.equal((await send(founder,{action:"approve",slug:"target",photoKey:"target.jpg"},"?manage=1")).status,409);
 assert.equal((await send(founder,{action:"approve",slug:"target",photoKey:entry.photo_key},"?manage=1")).status,200);
 assert.equal((await get(null,"?photo="+entry.photo_key)).status,200);
 assert.equal(f.raw.prepare("SELECT count(*) n FROM crown_entries WHERE withdrawn_ms IS NOT NULL").get().n,3);
});
