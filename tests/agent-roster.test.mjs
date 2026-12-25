import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {boot} from "./helpers/website-fixture.js";
import {createAgentRoster,rosterEnabled} from "../functions/_lib/agent-roster.js";
function fixture(t){
 const {raw,env}=boot();t.after(()=>raw.close());
 for(const file of ["website-topups","email-web-session","agent-signup-provenance","website-agent-roster"])
 raw.exec(readFileSync(new URL("../database/staged/"+file+".sql",import.meta.url),"utf8"));
 const member=raw.prepare("INSERT INTO members(id,status,adult_assurance_status,telegram_user_id) VALUES(?,'active','passed',?)");
 for(const [id,telegram] of [["founder","100"],["agent-a","101"],["agent-b","102"],["ada","103"],["tunde","104"],["other","105"],["unverified","106"],["no-consent","107"]])member.run(id,telegram);
 raw.exec("INSERT INTO staged_founder_roles(member_id) VALUES('founder')");
 const app=raw.prepare("INSERT INTO staged_agent_applications(member_id,display_name) VALUES(?,?)");
 const approve=raw.prepare("UPDATE staged_agent_applications SET state='approved',decided_by='founder',decided_at=datetime('now'),referral_code=? WHERE member_id=?");
 for(const id of ["agent-a","agent-b"]){app.run(id,id);approve.run("fixture-referral-"+id+"-001",id);}
 const assign=raw.prepare("INSERT INTO referral_credit_members(member_id,agent_id) VALUES(?,?)");
 const profile=raw.prepare("INSERT INTO member_profiles(member_id,public_name,gender) VALUES(?,?,?)");
 const verify=raw.prepare("INSERT INTO email_member_identities(provider_subject,member_id) VALUES(?,?)");
 const provenance=raw.prepare("INSERT INTO agent_signup_provenance(member_id,agent_id,consent_version,source) VALUES(?,?,1,'verified_email_signup')");
 for(const [id,a,g] of [["ada","agent-a","female"],["tunde","agent-a","male"],["other","agent-b","nonbinary"],["unverified","agent-a","male"],["no-consent","agent-a","prefer_not_to_say"]]){
  assign.run(id,a);profile.run(id,"Should never leak "+id,g);
  if(id!=="unverified")verify.run("subject-"+id,id);
  if(id!=="no-consent")provenance.run(id,a);
 }
 return {raw,env,service:createAgentRoster(env)};
}
test("consented roster and anonymous signup totals are isolated to original agent",async t=>{
 const f=fixture(t),s=f.service;
 assert.equal(rosterEnabled(f.env),false);
 assert.equal((await s.roster("agent-a")).verifiedSignupTotal,2);
 assert.equal((await s.roster("agent-a")).counts.total,0);
 assert.equal((await s.consentStatus("no-consent")).eligible,false);
 await assert.rejects(s.share("unverified","Hidden",true));
 await assert.rejects(s.share("no-consent","Hidden",true));
 await assert.rejects(s.share("ada","Ada 123",true));
 await assert.rejects(s.share("ada","Ada@example.com",true));
 await assert.rejects(s.share("ada","Ada",false));
 await s.share("ada","Ada",true);await s.share("other","Another",true);
 const a=await s.roster("agent-a"),b=await s.roster("agent-b");
 assert.equal(a.counts.female,1);assert.equal(a.counts.total,1);assert.equal(a.verifiedSignupTotal,2);
 assert.deepEqual(a.members.map(x=>x.label),["Ada"]);assert.deepEqual(b.members.map(x=>x.label),["Another"]);
 assert.deepEqual(Object.keys(a.members[0]).sort(),["gender","id","label"]);
 assert.doesNotMatch(JSON.stringify(a),/subject-|Should never leak|agent-b|Another|tunde/i);
 await assert.rejects(s.roster("ada"),e=>e.status===403);
 await assert.rejects(s.share("ada","Change",true));
 await s.withdraw("ada");assert.equal((await s.roster("agent-a")).counts.total,0);
});
test("provenance withdrawal, block, reassignment, role suspension and current gender are enforced",async t=>{
 const f=fixture(t),s=f.service;
 await s.share("ada","Ada",true);await s.share("tunde","Tunde",true);
 f.raw.exec("UPDATE member_profiles SET gender='prefer_not_to_say' WHERE member_id='ada'");
 assert.equal((await s.roster("agent-a")).counts.notShared,1);
 f.raw.exec("INSERT INTO member_blocks(blocker_id,blocked_id) VALUES('ada','agent-a')");
 assert.equal((await s.roster("agent-a")).counts.total,1);
 f.raw.exec("DELETE FROM member_blocks WHERE blocker_id='ada' AND blocked_id='agent-a'");
 assert.equal((await s.roster("agent-a")).counts.total,1);
 f.raw.exec("DELETE FROM agent_signup_provenance WHERE member_id='tunde'");
 assert.equal((await s.roster("agent-a")).counts.total,0);
 assert.equal(f.raw.prepare("SELECT count(*) n FROM staged_agent_roster_consents").get().n,0);
 await s.share("ada","Ada",true);
 // SQL-admin tampering of the assignment cannot expose the member to the new agent or old agent.
 f.raw.exec("UPDATE referral_credit_members SET agent_id='agent-b' WHERE member_id='ada'");
 assert.equal((await s.roster("agent-a")).counts.total,0);
 assert.equal((await s.roster("agent-b")).counts.total,0);
 f.raw.exec("UPDATE referral_credit_agents SET state='suspended' WHERE agent_id='agent-a'");
 await assert.rejects(s.roster("agent-a"),e=>e.status===403);
});
test("HTTP roster requires signed session, own subject, private response, same origin mutation; disabled gate still allows withdrawal",async t=>{
 const f=fixture(t);const {createHash}=await import("node:crypto");
 const {onRequestGet,onRequestPost}=await import("../functions/api/agent-roster.js");
 f.raw.exec(readFileSync(new URL("../database/staged/telegram-web-session.sql",import.meta.url),"utf8"));
 Object.assign(f.env,{EMORVA_AGENT_ROSTER_SCHEMA:"ready",EMORVA_AGENT_ROSTER_ENABLED:"true",AGENT_SIGNUP_PROVENANCE_SCHEMA:"ready",TELEGRAM_WEB_SIGNIN_ENABLED:"true",TELEGRAM_BOT_TOKEN:"fixture-only"});
 const cookie=(id,token)=>{f.raw.prepare("INSERT INTO telegram_web_sessions(token_hash,member_id,expires_at) VALUES(?,?,?)").run(createHash("sha256").update(token).digest("hex"),id,Math.floor(Date.now()/1000)+1000);return "__Host-emorva-web="+token;};
 const member=cookie("ada","1".repeat(64)),agent=cookie("agent-a","2".repeat(64)),other=cookie("agent-b","3".repeat(64));
 const origin="https://emorva.example";
 const req=(query="",headers={},data)=>new Request(origin+"/api/agent-roster"+query,{headers:{...headers,...(data?{"content-type":"application/json"}:{})},...(data?{method:"POST",body:JSON.stringify(data)}:{})});
 const get=(query,h)=>onRequestGet({request:req(query,h),env:f.env});
 const post=(data,h)=>onRequestPost({request:req("",h,data),env:f.env});
 assert.equal((await get("?view=agent",{})).status,401);
 assert.equal((await get("?view=agent",{cookie:member})).status,403);
 assert.equal((await post({action:"share",label:"Ada",consent:true},{cookie:member,origin:"https://evil.example"})).status,403);
 assert.equal((await post({action:"share",label:"Ada",consent:true},{cookie:member,origin})).status,200);
 const response=await get("?view=agent&agentId=agent-b",{cookie:agent});
 assert.match(response.headers.get("cache-control"),/private, no-store/);
 assert.equal((await response.json()).counts.total,1);
 assert.equal((await (await get("?view=agent&agentId=agent-a",{cookie:other})).json()).counts.total,0);
 f.env.EMORVA_AGENT_ROSTER_ENABLED="false";
 assert.equal((await get("?view=agent",{cookie:agent})).status,404);
 assert.equal((await post({action:"withdraw"},{cookie:member,origin})).status,200);
 assert.equal(f.raw.prepare("SELECT count(*) n FROM staged_agent_roster_consents").get().n,0);
});
