import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {binding} from "./helpers/d1-sqlite.js";
import {validPublicAgentSlug} from "../shared/agent-public-slug.js";
import {claimAgentSlug,agentSlugStatus,publicAgentSlug} from "../functions/_lib/agent-public-pages.js";
import {publicAgentDocument} from "../functions/_lib/agent-public-document.js";
import {onRequest as middleware} from "../functions/_middleware.js";
import {emailSession,emailCookie} from "../functions/_lib/email-signin.js";
import {onRequestPost as join,onRequestGet as joinStatus} from "../functions/api/agent-public-join.js";
const origin="https://emorva.afrinethub.com.ng";
const confirmed=id=>({id,email_confirmed_at:"2026-12-25T10:00:00Z"});
const first="d111e73e-8803-4a4b-a22b-8870bb676caa",second="d222e73e-8803-4a4b-a22b-8870bb676caa";
function fixture(t,named=false){
 const raw=new DatabaseSync(":memory:");t.after(()=>raw.close());
 for(const file of ["schema.sql","staged/agent-credit-ledger.sql","staged/agent-applications.sql","staged/website-topups.sql","staged/agent-onboarding-aliases.sql","staged/agent-signup-provenance.sql","staged/agent-public-slugs.sql","staged/agent-recruitment-clearances.sql","staged/email-web-session.sql"])
 raw.exec(readFileSync(new URL("../database/"+file,import.meta.url),"utf8"));
 raw.exec("INSERT INTO members(id,status) VALUES ('founder','active'); INSERT INTO staged_founder_roles(member_id) VALUES ('founder')");
 for(const id of ["a-one","a-two","pending-agent","unapproved"]){
  raw.prepare("INSERT INTO members(id,status) VALUES (?,?)").run(id,id==="pending-agent"?"pending":"active");
  raw.prepare("INSERT INTO staged_agent_applications(member_id,display_name) VALUES (?,?)").run(id,named&&id==="pending-agent"?"North Connect":named&&id==="a-one"?"South Connect":"Private identity");
  if(id!=="unapproved")raw.prepare("UPDATE staged_agent_applications SET state='approved',referral_code=?,decided_by='founder',decided_at=datetime('now') WHERE member_id=?").run("private-ref-fixture-"+id,id);
 }
 const env={DB:binding(raw),WEBSITE_AGENT_WORKSPACE_ENABLED:"true",AGENT_SIGNUP_PROVENANCE_SCHEMA:"ready",AGENT_SIGNUP_PROVENANCE:"approved",AGENT_PUBLIC_SLUG_SCHEMA:"ready",AGENT_PUBLIC_PAGES:"approved",EMAIL_SIGNIN_ENABLED:"true",EMAIL_PUBLIC_SIGNUP_ENABLED:"true",EMORVA_AUTH_URL:"https://project.supabase.co",EMORVA_AUTH_PUBLISHABLE_KEY:"sb_publishable_fixture"};
 const assigned=id=>raw.prepare("SELECT agent_id FROM referral_credit_members WHERE member_id=?").get("email:"+id)?.agent_id;
 const provenance=id=>raw.prepare("SELECT agent_id FROM agent_signup_provenance WHERE member_id=?").get("email:"+id)?.agent_id;
 return {raw,env,assigned,provenance};
}
test("safe slug grammar and reserved paths, case, unicode and encoded input rejected",()=>{
 for(const slug of ["lydia","team-mary","emma22"])assert.equal(validPublicAgentSlug(slug),true);
 for(const slug of ["admin","ad-min","app","legal","crown","paystack","robots","a","foo--bar","Foo","фоо","аdmin","%61dmin","foo/bar","../foo","foo-","123","foo.bar","founder1"])assert.equal(validPublicAgentSlug(slug),false,slug);
});
test("approved active agents must consent, cannot seize or change another permanent slug; pending/revoked fail closed",async t=>{
 const {env,raw}=fixture(t);
 await assert.rejects(claimAgentSlug(env,"a-one","lydia",false),/agree/);
 await assert.rejects(claimAgentSlug(env,"pending-agent","lydia",true),/active approved/);
 await assert.rejects(claimAgentSlug(env,"unapproved","lydia",true),/active approved/);
 assert.equal((await claimAgentSlug(env,"a-one","lydia",true)).slug,"lydia");
 assert.equal((await claimAgentSlug(env,"a-one","lydia",true)).slug,"lydia");
 await assert.rejects(claimAgentSlug(env,"a-two","lydia",true),/unavailable/);
 await assert.rejects(claimAgentSlug(env,"a-one","new-name",true),/permanent/);
 assert.throws(()=>raw.exec("UPDATE agent_public_slugs SET slug='else' WHERE agent_id='a-one'"),/immutable/);
 assert.deepEqual(await publicAgentSlug(env,"lydia"),{slug:"lydia"});
 raw.exec("UPDATE referral_credit_agents SET state='suspended' WHERE agent_id='a-one'");
 assert.equal(await publicAgentSlug(env,"lydia"),null);
 assert.deepEqual(await agentSlugStatus(env,"a-one"),{state:"unavailable"});
 await assert.rejects(claimAgentSlug(env,"a-two","lydia",true),/unavailable/);
});
test("canonical public page contains only consented slug, signup links and protected privacy headers",async t=>{
 const {env}=fixture(t);
 await claimAgentSlug(env,"a-one","lydia",true);
 const make=(url=origin+"/lydia",method="GET")=>publicAgentDocument({env,request:new Request(url,{method})},"lydia");
 const response=await make();
 assert.equal(response.status,200);assert.equal(response.headers.get("cache-control"),"private, no-store");assert.equal(response.headers.get("referrer-policy"),"no-referrer");
 const html=await response.text();
 assert.match(html,/@lydia/);assert.match(html,/agent=lydia&amp;mode=signup/);assert.doesNotMatch(html,/Private identity|private-ref|a-one/);
 assert.equal(await (await make(origin+"/lydia","HEAD")).text(),"");
 assert.equal((await make(origin+"/lydia","POST")).status,405);
 assert.equal(await make("https://emorva.pages.dev/lydia"),null);
 assert.equal(await publicAgentDocument({env:{...env,AGENT_PUBLIC_PAGES:undefined},request:new Request(origin+"/lydia")},"lydia"),null);
 const next=()=>new Response("original",{headers:{"content-type":"text/html"}});
 for(const path of ["/crown","/terms","/app"]){const r=await middleware({env,request:new Request(origin+path),next});assert.equal(await r.text(),"original");assert.equal(r.status,200)}
 const absent=await middleware({env,request:new Request(origin+"/unknown-person"),next});assert.equal(absent.status,404);
});
test("new verified signup with consent binds once and captures immutable proof; existing login/confirmation never reassigns",async t=>{
 const f=fixture(t);await claimAgentSlug(f.env,"a-one","lydia",true);await claimAgentSlug(f.env,"a-two","mary",true);
 await emailSession(f.env,confirmed(first),{enroll:true,publicAgentSlug:"lydia",publicAgentConsent:true});
 assert.equal(f.assigned(first),"a-one");assert.equal(f.provenance(first),"a-one");
 await emailSession(f.env,confirmed(first),{enroll:true,publicAgentSlug:"mary",publicAgentConsent:true});
 assert.equal(f.assigned(first),"a-one");assert.equal(f.provenance(first),"a-one");
 await emailSession(f.env,confirmed(second),{enroll:true,publicAgentSlug:"mary",publicAgentConsent:false});
 assert.equal(f.assigned(second),undefined);assert.equal(f.provenance(second),undefined);
});
test("signed-in unassigned members must explicitly consent; assigning never writes first-signup proof or reassigns",async t=>{
 const f=fixture(t);await claimAgentSlug(f.env,"a-one","lydia",true);await claimAgentSlug(f.env,"a-two","mary",true);
 const token=await emailSession(f.env,confirmed(first),{enroll:true}),cookie=emailCookie(token).split(";")[0];
 const get=slug=>joinStatus({env:f.env,request:new Request(origin+"/api/agent-public-join?slug="+slug,{headers:{cookie}})});
 const post=(slug,consent,requestOrigin=origin)=>join({env:f.env,request:new Request(origin+"/api/agent-public-join",{method:"POST",headers:{cookie,origin:requestOrigin,"content-type":"application/json"},body:JSON.stringify({slug,consent})})});
 assert.equal((await (await get("lydia")).json()).state,"unassigned");
 assert.equal((await post("lydia",false)).status,400);
 assert.equal((await post("lydia",true,"https://elsewhere.example")).status,403);
 assert.equal((await (await post("lydia",true)).json()).state,"linked");
 assert.equal(f.assigned(first),"a-one");assert.equal(f.provenance(first),undefined);
 assert.equal((await post("mary",true)).status,409);
 assert.equal(f.assigned(first),"a-one");
});

test("approved email-verified recruiter with pending adult check can share named Crown link without gaining verified-agent or payment privileges",async t=>{
 const f=fixture(t,true);
 f.raw.exec("INSERT INTO email_member_identities(provider_subject,member_id) VALUES('fixture-recruiter-subject','pending-agent')");
 const {agentRecruitmentName,recruiterByName}=await import("../functions/_lib/agent-recruitment-links.js");
 const {agentOnboardingStatus}=await import("../functions/_lib/agent-onboarding-links.js");
 assert.equal(await agentRecruitmentName(f.env,"pending-agent"),"north-connect");
 assert.deepEqual(await agentOnboardingStatus(f.env,"pending-agent"),{state:"verification-required",recruitmentSlug:"north-connect"});
 assert.equal(f.raw.prepare("SELECT count(*) n FROM website_verified_credit_agents WHERE agent_id='pending-agent'").get().n,0);
 const next=()=>new Response("missing",{headers:{"content-type":"text/html"}});
 const handle=path=>middleware({env:f.env,request:new Request(origin+path),next});
 const crown=await handle("/north-connect/crown");
 assert.equal(crown.status,302);
 assert.equal(crown.headers.get("location"),"/crown?agentInvite=north-connect");
 assert.ok(!crown.headers.get("location").includes("fixture"));
 const signup=await handle("/north-connect?return=%2Fcrown");
 assert.equal(signup.headers.get("location"),"/sign-in/email?join=private-ref-fixture-pending-agent&mode=signup&agentInvite=north-connect&return=%2Fcrown");
 const login=await handle("/north-connect?return=%2Fcrown&mode=login");
 assert.equal(login.headers.get("location"),"/sign-in/email?join=private-ref-fixture-pending-agent&mode=login&agentInvite=north-connect&return=%2Fcrown");
 await emailSession(f.env,confirmed(first),{enroll:true,onboardingCode:"private-ref-fixture-pending-agent",namedRecruiterSlug:"north-connect",recruitmentConsent:true});
 assert.equal(f.assigned(first),"pending-agent");
 assert.equal(f.provenance(first),"pending-agent");
 assert.equal(f.raw.prepare("SELECT status FROM members WHERE id='pending-agent'").get().status,"pending");
 assert.equal(f.raw.prepare("SELECT adult_assurance_status FROM members WHERE id='pending-agent'").get().adult_assurance_status,"unverified");
 await emailSession(f.env,confirmed(first),{enroll:true,onboardingCode:"private-ref-fixture-a-one",namedRecruiterSlug:"south-connect",recruitmentConsent:true});
 assert.equal(f.assigned(first),"pending-agent");
 f.raw.exec("UPDATE members SET adult_assurance_status='failed' WHERE id='pending-agent'");
 assert.deepEqual(await agentOnboardingStatus(f.env,"pending-agent"),{state:"age-review-required"});
 assert.equal(await recruiterByName(f.env,"north-connect"),null);
 assert.equal((await handle("/north-connect/crown")).status,404);
 assert.equal((await handle("/north-connect")).status,404);
 const cleared={...f.env,AGENT_RECRUITMENT_CLEARANCES:"approved"};
 f.raw.exec("INSERT INTO agent_recruitment_clearances(member_id,granted_by,attestation) VALUES('pending-agent','founder','founder-physical-verification')");
 assert.equal(await recruiterByName(f.env,"north-connect"),null,"default off");
 assert.equal((await recruiterByName(cleared,"north-connect"))?.agentId,"pending-agent");
 f.raw.exec("UPDATE members SET adult_assurance_status='failed' WHERE id='a-one'");
 assert.equal(await recruiterByName(cleared,"south-connect"),null,"no clearance for another failed agent");
 f.raw.exec("UPDATE members SET adult_assurance_status='unverified' WHERE id='a-one'");
 assert.throws(()=>f.raw.exec("INSERT INTO agent_recruitment_clearances(member_id,granted_by,attestation) VALUES('unapproved','founder','founder-physical-verification')"),/only an active approved recruiter/);
 assert.deepEqual(await agentOnboardingStatus(cleared,"pending-agent"),{state:"verification-required",recruitmentSlug:"north-connect"});
 assert.equal((await middleware({env:cleared,request:new Request(origin+"/north-connect/crown"),next})).status,302);
 await emailSession(cleared,confirmed(second),{enroll:true,onboardingCode:"private-ref-fixture-pending-agent",namedRecruiterSlug:"north-connect",recruitmentConsent:true});
 assert.equal(f.assigned(second),"pending-agent");
 assert.equal(f.provenance(second),"pending-agent");
 assert.equal(f.raw.prepare("SELECT adult_assurance_status FROM members WHERE id='pending-agent'").get().adult_assurance_status,"failed");
 assert.equal(f.raw.prepare("SELECT count(*) n FROM website_verified_credit_agents WHERE agent_id='pending-agent'").get().n,0);
 f.raw.exec("UPDATE agent_recruitment_clearances SET revoked_at=datetime('now') WHERE member_id='pending-agent'");
 assert.equal(await recruiterByName(cleared,"north-connect"),null,"revocation stops recruitment again");
 const third="d333e73e-8803-4a4b-a22b-8870bb676caa";
 f.raw.exec("UPDATE members SET adult_assurance_status='unverified' WHERE id='pending-agent'");
 f.raw.exec("INSERT INTO members(id,status) VALUES ('duplicate-agent','active'); INSERT INTO staged_agent_applications(member_id,display_name) VALUES ('duplicate-agent','North Connect'); UPDATE staged_agent_applications SET state='approved',referral_code='duplicate-code-fixture-12345',decided_by='founder',decided_at=datetime('now') WHERE member_id='duplicate-agent'");
 assert.equal(await recruiterByName(f.env,"north-connect"),null);
 assert.equal((await handle("/north-connect/crown")).status,404);
 await emailSession(f.env,confirmed(third),{enroll:true,onboardingCode:"private-ref-fixture-pending-agent",namedRecruiterSlug:"north-connect",recruitmentConsent:true});
 assert.equal(f.assigned(third),undefined);
 assert.equal(f.provenance(third),undefined);
 f.raw.exec("UPDATE referral_credit_agents SET state='suspended' WHERE agent_id IN ('pending-agent','duplicate-agent')");
 assert.equal(await recruiterByName(f.env,"north-connect"),null);
 assert.equal(await agentRecruitmentName(f.env,"pending-agent"),null);
});

test("Emorva-owned direct network uses one approved founder agent, not a fake member or separate subaccount",async t=>{
 const f=fixture(t,true);
 f.raw.exec("INSERT INTO staged_agent_applications(member_id,display_name) VALUES('founder','Founder brand'); UPDATE staged_agent_applications SET state='approved',referral_code='platform-owned-agent-fixture',decided_by='founder',decided_at=datetime('now') WHERE member_id='founder'");
 const {recruiterByName,agentRecruitmentName}=await import("../functions/_lib/agent-recruitment-links.js");
 assert.equal((await recruiterByName(f.env,"emorva-network")).agentId,"founder");
 assert.equal(await agentRecruitmentName(f.env,"founder"),"emorva-network");
 const next=()=>new Response("missing",{headers:{"content-type":"text/html"}});
 const handle=path=>middleware({env:f.env,request:new Request(origin+path),next});
 assert.equal((await handle("/emorva-network/crown")).headers.get("location"),"/crown?agentInvite=emorva-network");
 assert.equal((await handle("/emorva-network?return=%2Fcrown")).headers.get("location"),"/sign-in/email?join=platform-owned-agent-fixture&mode=signup&agentInvite=emorva-network&return=%2Fcrown");
 await emailSession(f.env,confirmed(first),{enroll:true,onboardingCode:"platform-owned-agent-fixture",namedRecruiterSlug:"emorva-network",recruitmentConsent:true});
 assert.equal(f.assigned(first),"founder");
 assert.equal(f.provenance(first),"founder");
 f.raw.exec("INSERT INTO staged_founder_roles(member_id) VALUES ('a-one')");
 assert.equal(await recruiterByName(f.env,"emorva-network"),null);
});

test("new applications cannot collide with existing named or consented agent links",async t=>{
 const f=fixture(t,true);
 const {agentWorkspaceSql}=await import("../functions/_lib/agent-workspace.js");
 f.raw.exec("INSERT INTO members(id,status) VALUES ('new-agent','pending'),('other-agent','pending')");
 const apply=f.raw.prepare(agentWorkspaceSql.applyNamed);
 assert.equal(apply.run({"?1":"NORTH CONNECT","?2":"new-agent","?3":"north-connect"}).changes,0);
 assert.equal(apply.run({"?1":"Fresh Connect","?2":"new-agent","?3":"fresh-connect"}).changes,1);
 assert.equal(apply.run({"?1":"Fresh Connect","?2":"other-agent","?3":"fresh-connect"}).changes,0);
 await assert.rejects(claimAgentSlug(f.env,"a-one","fresh-connect",true),/unavailable/);
 await assert.rejects(claimAgentSlug(f.env,"a-one","north-connect",true),/unavailable/);
 await claimAgentSlug(f.env,"a-one","separate-link",true);
 assert.equal(apply.run({"?1":"Separate Link","?2":"other-agent","?3":"separate-link"}).changes,0);
 assert.equal(apply.run({"?1":"Other Connect","?2":"other-agent","?3":"other-connect"}).changes,1);
});
