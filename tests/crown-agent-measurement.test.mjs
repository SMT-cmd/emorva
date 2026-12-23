import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {agentMeasurementEnabled, agentMeasurementInstalled, ownCrownAgentConsent,
 setCrownAgentConsent, crownAgentSummary, hasEligibleCrownAgent} from "../functions/_lib/crown-agent-measurement.js";
import {onRequestGet as crownApi} from "../functions/api/crown.js";
const ts=Date.UTC(2026,11,23,14,0);
const sql=name=>readFileSync(new URL("../database/staged/"+name,import.meta.url),"utf8");
function fixture(t){
 const isolated=new DatabaseSync(":memory:"), member=new DatabaseSync(":memory:");
 t.after(()=>{isolated.close();member.close()});
 isolated.exec(sql("crown-build-wave-live.sql"));
 isolated.exec(sql("crown-agent-measurement.sql"));
 member.exec(`CREATE TABLE members(id TEXT PRIMARY KEY,status TEXT,adult_assurance_status TEXT);
 CREATE TABLE referral_credit_members(member_id TEXT PRIMARY KEY,agent_id TEXT,created_at TEXT);
 CREATE TABLE approved_agents(agent_id TEXT PRIMARY KEY,display_name TEXT,state TEXT);
 CREATE VIEW website_verified_credit_agents AS SELECT agent_id,display_name FROM approved_agents WHERE state='active';
 CREATE TABLE agent_onboarding_aliases(agent_id TEXT PRIMARY KEY,alias TEXT);
 CREATE TABLE agent_signup_provenance(member_id TEXT PRIMARY KEY,agent_id TEXT,captured_at TEXT,consent_version INTEGER,source TEXT);
 INSERT INTO approved_agents VALUES('agent-1','Agent A','active'),('agent-2','Agent B','active'),('agent-3','Agent C','suspended');
 INSERT INTO agent_onboarding_aliases VALUES('agent-1','alpha1'),('agent-2','bravo2');`);
 const wrap=db=>({prepare(q){const st=db.prepare(q);return {bind(...args){return {
  async first(){return st.get(...args)},async all(){return {results:st.all(...args)}},async run(){return {meta:st.run(...args)}}
 }}}}});
 const db=wrap(isolated),DB=wrap(member);
 const enabled={CROWN_BW_AGENT_MEASUREMENT_SCHEMA:"ready",CROWN_BW_AGENT_MEASUREMENT:"approved",DB};
 isolated.prepare("INSERT INTO crown_rounds VALUES ('round',?,?,1)").run(ts-86400000,ts+86400000);
 function entrant(id,{agent="agent-1",status="active",adult="passed",approved=ts-2000,withdrawn=null,linked="2026-12-22 14:00:00"}={}){
  member.prepare("INSERT INTO members VALUES(?,?,?)").run("member-"+id,status,adult);
  if(agent)member.prepare("INSERT INTO referral_credit_members VALUES(?,?,?)").run("member-"+id,agent,linked);
  isolated.prepare("INSERT INTO crown_entries VALUES ('round',?,?,?,?,?,?,?)").run("entrant-"+id,"member-"+id,"Private participant "+id,id+".jpg",ts-3000,approved,withdrawn);
 }
 function order(id,votes,state="success"){
  isolated.prepare(`INSERT INTO crown_live_orders(reference,buyer,round_id,slug,votes,amount_minor,created_ms,
    paid_ms,reversed_ms,opens_ms,closes_ms,email_hash,rules_digest,provider,account,merchant,state)
    VALUES (?,'buyer','round',?,?,?,?,?,?,?,?,?,?,'kora','account','merchant',?)`)
    .run("some-order-"+id+"-"+state,"entrant-"+id,votes,votes*5000,ts-4000,
      ["success","refunded"].includes(state)?ts-2000:null,state==="refunded"?ts-1000:null,ts-10000,ts+10000,
      "a".repeat(64),"b".repeat(64),state);
 }
 const opt=(id,v=true,env=enabled)=>setCrownAgentConsent({db,env,roundId:"round",memberId:"member-"+id,optedIn:v,now:ts});
 const summary=()=>crownAgentSummary(db,DB,"round");
 return {db,DB,isolated,member,enabled,entrant,opt,summary,order};
}
test("opt-in is explicit and off by default; withdrawal works while reporting is paused",async t=>{
 const f=fixture(t);f.entrant("one");
 assert.equal(agentMeasurementInstalled({}),false);
 assert.equal(agentMeasurementEnabled({CROWN_BW_AGENT_MEASUREMENT:"approved"}),false);
 assert.equal(await ownCrownAgentConsent(f.db,"round","member-one"),false);
 await assert.rejects(f.opt("one",true,{DB:f.DB}),/unavailable/);
 await assert.rejects(f.opt("one",true,{...f.enabled,CROWN_BW_AGENT_MEASUREMENT:undefined}),/not open/);
 await assert.rejects(f.opt("one","true"),/unavailable/);
 await assert.rejects(f.opt("other"),/eligible agent link/);
 f.entrant("nolink",{agent:null});
 assert.equal(await hasEligibleCrownAgent(f.DB,"member-nolink"),false);
 await assert.rejects(f.opt("nolink"),/eligible agent link/);
 await f.opt("one");await f.opt("one");
 assert.equal(await ownCrownAgentConsent(f.db,"round","member-one"),true);
 assert.equal(f.isolated.prepare("SELECT count(*) n FROM crown_agent_measurement_consents").get().n,1);
 await f.opt("one",false,{...f.enabled,CROWN_BW_AGENT_MEASUREMENT:undefined});
 assert.equal(await ownCrownAgentConsent(f.db,"round","member-one"),false);
});
test("only grouped opted-in approved entrants above the threshold; refunds and unpaid orders excluded",async t=>{
 const f=fixture(t);
 for (const n of ["a","b","c","nopermission","notreviewed","withdrawn","late","inactive","unverified","suspended","small1","small2"]){
  f.entrant(n,{ ...(n==="notreviewed"?{approved:null}:{}),...(n==="late"?{linked:"2026-12-23 14:00:01"}:{}),
   ...(n==="suspended"?{agent:"agent-3"}:{}),...(n==="inactive"?{status:"pending"}:{}),
   ...(n==="unverified"?{adult:"unverified"}:{}),...(n.startsWith("small")?{agent:"agent-2"}:{}) });
 }
 for(const n of ["a","b","c","notreviewed","withdrawn","late","small1","small2"])await f.opt(n);
 f.member.prepare("UPDATE members SET status='pending' WHERE id='member-c'").run();
 f.isolated.prepare("UPDATE crown_entries SET withdrawn_ms=? WHERE slug='entrant-withdrawn'").run(ts+2000);
 for(const n of ["a","b","c","nopermission","notreviewed","withdrawn","late","small1","small2"]) f.order(n,2);
 f.order("a",4,"refunded"); f.order("a",6,"review"); f.order("a",8,"pending");
 assert.deepEqual(await f.summary(),{rows:[],limited:false,cohortMin:3});
 f.member.prepare("UPDATE members SET status='active' WHERE id='member-c'").run();
 const report=await f.summary();
 assert.deepEqual(report,{rows:[{agent:"Agent A",alias:"alpha1",linkedEntrants:3,countedVotes:6}],limited:false,cohortMin:3});
 assert.equal(JSON.stringify(report).includes("member-"),false);
 assert.equal(JSON.stringify(report).includes(".jpg"),false);
 assert.equal(JSON.stringify(report).includes("Private participant"),false);
 await f.opt("b",false);
 assert.deepEqual((await f.summary()).rows,[]);
});
test("the founder report is inaccessible on a public request or an untrusted management request",async t=>{
 const f=fixture(t);
 const origin="https://emorva.afrinethub.com.ng";
 const now=Date.now(), opens=now-60000, closes=now+60000;
 const rules="Test rules text for fixture only, with no real payment and no public contest.";
 const digest=createHash("sha256").update(rules).digest("hex");
 f.isolated.prepare("UPDATE crown_rounds SET opens_ms=?,closes_ms=? WHERE id='round'").run(opens,closes);
 f.isolated.prepare("INSERT INTO crown_live_rules VALUES('round',?,?,?,?,?)").run(rules,digest,opens,closes,opens-1000);
 const env={...f.enabled,CROWN_BW_RULES_SHA256:digest,CROWN_BW_PUBLIC:"approved",CROWN_BW_PROVIDER:"kora",
 CROWN_BW_ACCOUNT:"account",CROWN_BW_MERCHANT:"merchant",CROWN_BUILD_WAVE_DB:f.db,CROWN_BW_CALLBACK:"a".repeat(32)};
 const publicResult=await crownApi({env,request:new Request(origin+"/api/crown")});
 const publicData=await publicResult.json();
 assert.equal(publicResult.status,200);
 assert.equal(publicData.phase,"open");
 assert.equal(Object.hasOwn(publicData,"agentMeasurement"),false);
 assert.equal(Object.hasOwn(publicData,"ownAgentMeasurement"),false);
 const manage=await crownApi({env,request:new Request(origin+"/api/crown?manage=1",{headers:{Authorization:"Bearer untrusted"}})});
 assert.equal(manage.status,403);
});

test("proven recruitment cohort needs first-signup evidence plus Crown consent, and vanishes on revocation",async t=>{
 const f=fixture(t);
 for(const id of ["a","b","c","old-linked","not-opted","wrong-agent","late-proof"]){
   f.entrant(id);
   if(id!=="not-opted")await f.opt(id);
   f.order(id,2);
 }
 const add=(id,agent="agent-1",captured="2026-12-22 14:00:00")=>
  f.member.prepare("INSERT INTO agent_signup_provenance VALUES(?,?,?,1,'verified_email_signup')").run("member-"+id,agent,captured);
 for(const id of ["a","b","c","not-opted"])add(id);
 add("wrong-agent","agent-2"); add("late-proof","agent-1","2026-12-23 14:00:01");
 f.order("a",4,"refunded");
 const enabled=()=>crownAgentSummary(f.db,f.DB,"round",{provenance:true});
 assert.equal(Object.hasOwn(await f.summary(),"recruitmentRows"),false);
 const report=await enabled();
 assert.deepEqual(report.recruitmentRows,[{agent:"Agent A",alias:"alpha1",proofEntrants:3,countedVotes:6}]);
 assert.equal(JSON.stringify(report).includes("member-"),false);
 f.member.prepare("DELETE FROM agent_signup_provenance WHERE member_id='member-c'").run();
 assert.deepEqual((await enabled()).recruitmentRows,[]);
});
