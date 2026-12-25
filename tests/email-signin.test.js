import {onRequestGet as readSignupProof,onRequestPost as removeSignupProof} from "../functions/api/agent-signup-provenance.js";
import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {binding} from "./helpers/d1-sqlite.js";
import {postWith,onRequestGet} from "../functions/api/email-signin.js";
import {onRequestGet as resolveOnboardingLink} from "../functions/a/[alias].js";
import {issueHandoff,redeemHandoff,webCookie} from "../functions/_lib/telegram-web-session.js";
import {onRequestGet as me,onRequestPost as saveProfile} from "../functions/api/me.js";

const origin="https://emorva.example";
const email="person@example.test",password="Long Password Example",code="123456";
const user={id:"df71e73e-8803-4a4b-a22b-8870bb676caa",email_confirmed_at:"2026-01-01T00:00:00Z"};
function setup(){
 const sql=new DatabaseSync(":memory:");
 for(const f of ["schema.sql","0002_member_features.sql","0003_connection_workflow.sql","staged/member-location.sql","staged/email-web-session.sql"])sql.exec(readFileSync(new URL("../database/"+f,import.meta.url),"utf8"));
 const env={DB:binding(sql),EMAIL_SIGNIN_ENABLED:"true",EMAIL_PUBLIC_SIGNUP_ENABLED:"true",EMORVA_AUTH_URL:"https://project.supabase.co",EMORVA_AUTH_PUBLISHABLE_KEY:"sb_publishable_fixture"};
 const calls=[];
 const state={confirmed:false,verifiedOtp:false,recoveryOtp:false,openSignup:false};
 let saved=password;
 const post=postWith(async(url,options)=>{
  const route=url.split("/auth/v1/")[1], body=JSON.parse(options.body);
  calls.push([route,body,options.headers]);
  if(state.emailError&&["signup","recover"].includes(route))return Response.json({error_code:state.emailError}, {status:422});
  if(route==="signup")return Response.json(state.openSignup?{access_token:"bad-config"}:{user:{id:user.id}});
  if(route==="recover")return Response.json({});
  if(route==="verify"){
   if(body.token!==code||(body.type==="signup"?state.verifiedOtp:state.recoveryOtp))return Response.json({}, {status:400});
   if(body.type==="signup"){state.verifiedOtp=true;state.confirmed=true;}else{state.recoveryOtp=true;}
   return Response.json({user,access_token:"provider-secret",refresh_token:"provider-refresh"});
  }
  if(route==="user"){assert.equal(options.headers.authorization,"Bearer provider-secret");saved=body.password;return Response.json(user);}
  if(route==="token?grant_type=password")return state.confirmed&&body.password===saved?Response.json({user,access_token:"provider-secret"}):Response.json({}, {status:400});
  throw Error("Unexpected route");
 });
 const get=cookie=>new Request(origin+"/api/email-signin",{headers:cookie?{cookie}:{}});
 const write=(action,data={},headers={})=>post({env,request:new Request(origin+"/api/email-signin",{method:"POST",headers:{origin,"content-type":"application/json",...headers},body:JSON.stringify({action,email,...data})})});
 return {sql,env,get,write,state,calls};
}
test("verification is required; confirmed signup and password login share one pending member",async()=>{
 const {sql,env,get,write,calls}=setup();
 assert.equal((await write("signup",{password},{origin:"https://elsewhere.example"})).status,403);
 assert.equal(calls.length,0);
 assert.equal((await write("signup",{password})).status,200);
 assert.equal((await write("login",{password})).status,401);
 assert.equal(sql.prepare("SELECT count(*) n FROM members").get().n,0);
 const result=await write("confirm",{code});
 assert.equal(result.status,200);
 assert.deepEqual(await result.json(),{signedIn:true});
 const header=result.headers.get("set-cookie");
 assert.match(header,/Secure; HttpOnly; SameSite=Strict/);
 assert.doesNotMatch(header,/provider-|person@/);
 const cookie=header.split(";")[0];
 const member=await (await me({env,request:get(cookie)})).json();
 assert.equal(member.status,"pending");assert.equal(member.ageAssurance,"unverified");
 assert.equal((await write("confirm",{code})).status,401);
 assert.equal((await write("login",{password})).status,200);
 assert.equal(sql.prepare("SELECT count(*) n FROM members").get().n,1);
});

test("email entry identifies an existing Telegram website session without claiming it is an email session",async t=>{
 const {sql,env,get,write,calls}=setup();
 t.after(()=>sql.close());
 sql.exec(readFileSync(new URL("../database/staged/telegram-web-session.sql",import.meta.url),"utf8"));
 Object.assign(env,{TELEGRAM_BOT_TOKEN:"test-bot",TELEGRAM_WEB_SIGNIN_ENABLED:"true",TELEGRAM_PUBLIC_SIGNUP_ENABLED:"true"});
 const handoff=await issueHandoff(env,"301");
 const cookie=webCookie(await redeemHandoff(env,handoff.code,handoff.pin)).split(";")[0];
 const status=async request=>await (await onRequestGet({env,request})).json();
 assert.deepEqual(await status(get()),{enabled:true,signedIn:false,telegramSignedIn:false,signupEnabled:true});
 assert.deepEqual(await status(get(cookie)),{enabled:true,signedIn:false,telegramSignedIn:true,signupEnabled:true});
 assert.equal((await write("signup",{password},{cookie})).status,409);
 assert.equal(calls.length,0);
 env.EMAIL_SIGNIN_ENABLED="false";
 assert.deepEqual(await status(get(cookie)),{enabled:false,signedIn:false,telegramSignedIn:true,signupEnabled:false});
});

test("email delivery failures leave the user on the current form without exposing provider details",async t=>{
 const {sql,state,write}=setup();
 t.after(()=>sql.close());
 state.emailError="email_address_not_authorized";
 for(const action of ["signup","recover"]){
  const result=await write(action,{password});
  assert.equal(result.status,503);
  const body=await result.json();
  assert.equal(body.checkEmail,undefined);
  assert.match(JSON.stringify(body),/couldn.t request an email code/);
  assert.doesNotMatch(JSON.stringify(body),/email_address_not_authorized/);
 }
 state.emailError="user_already_exists";
 assert.deepEqual(await (await write("signup",{password})).json(),{checkEmail:true});
 state.emailError="weak_password";
 assert.equal((await write("signup",{password})).status,400);
});
test("email transport uses a bounded timeout, fails safely, and does not retry a code request",async t=>{
 const {sql,env}=setup();
 t.after(()=>sql.close());
 let failed="timeout",calls=0;
 const deadline=t.mock.method(AbortSignal,"timeout",()=>{
  return failed==="timeout"?AbortSignal.abort(new DOMException("expired","TimeoutError")):new AbortController().signal;
 });
 const warnings=t.mock.method(console,"warn",()=>{});
 const post=postWith(async(_url,options)=>{
  calls++;
  if(failed==="timeout"||failed==="network")throw new Error("private@example.test provider-secret");
  return Response.json({message:"private@example.test provider-secret"},{status:502});
 });
 for(const mode of ["timeout","network","provider"]){
  failed=mode;
  const response=await post({env,request:new Request(origin+"/api/email-signin",{method:"POST",headers:{origin,"content-type":"application/json"},body:JSON.stringify({action:"recover",email})})});
  assert.equal(response.status,503);
  const out=await response.json();
  assert.equal(out.checkEmail,undefined);
  assert.doesNotMatch(out.error,/private@|provider-secret/);
  if(mode==="timeout")assert.match(out.error,/check your email before trying again/);
 }
 assert.equal(calls,3,"delivery requests must not be repeated automatically");
 assert.deepEqual(deadline.mock.calls.map(x=>x.arguments),[[15000],[15000],[15000]]);
 assert.deepEqual(warnings.mock.calls.map(x=>{const [,v]=x.arguments;return [v.operation,v.reason,v.status];}),[
  ["recover","timeout",null],["recover","connection",null],["recover","provider_response",502],
 ]);
 assert.doesNotMatch(JSON.stringify(warnings.mock.calls.map(x=>x.arguments)),/private@|provider-secret|person@|sb_publishable/);
});
test("the Workers-compatible redirect policy never forwards account details",async t=>{
 const {sql,env}=setup();
 t.after(()=>sql.close());
 const warnings=t.mock.method(console,"warn",()=>{});
 const calls=[];
 const post=postWith(async(url,options)=>{
  calls.push([url,options.redirect]);
  return Response.redirect("https://unexpected.example/private",307);
 });
 const response=await post({env,request:new Request(origin+"/api/email-signin",{method:"POST",headers:{origin,"content-type":"application/json"},body:JSON.stringify({action:"signup",email,password})})});
 assert.equal(response.status,503);
 assert.equal((await response.json()).checkEmail,undefined);
 assert.deepEqual(calls,[[env.EMORVA_AUTH_URL+"/auth/v1/signup","manual"]]);
 assert.equal(warnings.mock.calls[0].arguments[1].reason,"provider_redirect");
 assert.doesNotMatch(JSON.stringify(warnings.mock.calls[0].arguments),/unexpected\.example|person@|sb_publishable/);
});
test("password recovery revokes sessions; the founder pilot and misconfigured signup fail closed",async()=>{
 const {env,get,write,state}=setup();
 state.openSignup=true;
 assert.equal((await write("signup",{password})).status,503);
 state.openSignup=false;
 const session=(await write("confirm",{code})).headers.get("set-cookie").split(";")[0];
 const status=async()=>await (await onRequestGet({env,request:get(session)})).json();
 assert.equal((await status()).signedIn,true);
 assert.equal((await write("recover")).status,200);
 const reset=await write("reset",{code,password:"A different password"});
 assert.equal(reset.status,200);
 assert.equal((await status()).signedIn,false);
 assert.equal((await write("login",{password})).status,401);
 assert.equal((await write("login",{password:"A different password"})).status,200);
 env.TELEGRAM_FOUNDER_PILOT_ONLY="true";
 assert.equal((await status()).enabled,false);
 assert.equal((await write("signup",{password})).status,404);
});

test("expired email sessions can sign in again; sign-out clears browser credentials",async()=>{
 const {sql,env,get,write}=setup();
 try{
  const initial=(await write("confirm",{code})).headers.get("set-cookie").split(";")[0];
  const state=async cookie=>(await onRequestGet({env,request:get(cookie)})).json();
  assert.equal((await write("login",{password},{cookie:initial})).status,409);
  sql.exec("UPDATE email_web_sessions SET expires_at=0");
  assert.equal((await state(initial)).signedIn,false);
  const resumed=(await write("login",{password},{cookie:initial})).headers.get("set-cookie").split(";")[0];
  assert.equal((await state(resumed)).signedIn,true);
  const logout=await write("logout",{},{cookie:resumed});
  assert.equal(logout.status,200);
  assert.equal(logout.headers.getSetCookie().length,2);
  assert.equal((await state(resumed)).signedIn,false);
  assert.equal(sql.prepare("SELECT count(*) n FROM members").get().n,1);
 }finally{sql.close();}
});

test("email sign-in does not open public enrollment and an invite limits provider calls",async t=>{
 const {sql,env,write,calls, state}=setup();
 t.after(()=>sql.close());
 delete env.EMAIL_PUBLIC_SIGNUP_ENABLED;
 assert.deepEqual(await (await write("signup",{password})).json(),{checkEmail:true});
 assert.equal(calls.length,0);
 state.confirmed=true;
 assert.equal((await write("login",{password})).status,403);
 assert.equal(sql.prepare("SELECT count(*) n FROM members").get().n,0);
 env.EMAIL_PILOT_EMAILS=JSON.stringify([email]);
 env.EMAIL_PUBLIC_SIGNUP_ENABLED="true";
 const count=calls.length;
 for(const action of ["signup","recover","login","confirm","reset"]){
  const reply=await write(action,{email:"uninvited@example.test",password,code});
  assert.equal(reply.status,["signup","recover"].includes(action)?200:401);
 }
 assert.equal(calls.length,count);
 assert.equal((await write("login",{password})).status,200);
 assert.equal(sql.prepare("SELECT count(*) n FROM members").get().n,1);
 delete env.EMAIL_PILOT_EMAILS;
 delete env.EMAIL_PUBLIC_SIGNUP_ENABLED;
 assert.equal((await write("login",{password})).status,200,"existing enrolled members can return");
});

test("a new confirmed email account is automatically linked to its approved onboarding agent exactly once",async t=>{
 const {sql,env,write,calls}=setup();
 t.after(()=>sql.close());
 for(const f of ["staged/agent-credit-ledger.sql","staged/agent-applications.sql","staged/website-topups.sql","staged/agent-onboarding-aliases.sql"])
  sql.exec(readFileSync(new URL("../database/"+f,import.meta.url),"utf8"));
 env.WEBSITE_AGENT_WORKSPACE_ENABLED="true";
 sql.exec(`INSERT INTO members(id,status) VALUES ('agent-a','active'),('agent-b','active'),('founder','active');
 INSERT INTO staged_founder_roles(member_id) VALUES ('founder');
 INSERT INTO staged_agent_applications(member_id,display_name) VALUES ('agent-a','Agent A'),('agent-b','Agent B');
 UPDATE staged_agent_applications SET state='approved',referral_code='agent-a-onboarding-code',decided_by='founder',decided_at=datetime('now') WHERE member_id='agent-a';
 UPDATE staged_agent_applications SET state='approved',referral_code='agent-b-onboarding-code',decided_by='founder',decided_at=datetime('now') WHERE member_id='agent-b';`);
 const alias=sql.prepare("SELECT alias FROM agent_onboarding_aliases WHERE agent_id='agent-a'").get().alias;
 const redirect=await resolveOnboardingLink({env,params:{alias}});
 assert.equal(redirect.status,302);
 const onboardingCode=new URL(redirect.headers.get("location"),origin).searchParams.get("join");
 assert.equal((await write("signup",{password,onboardingCode})).status,200);
 assert.equal(sql.prepare("SELECT count(*) AS n FROM referral_credit_members").get().n,0);
 assert.equal((await write("confirm",{code,onboardingCode})).status,200);
 const assigned=sql.prepare("SELECT agent_id FROM referral_credit_members WHERE member_id=?");
 assert.equal(assigned.get("email:"+user.id)?.agent_id,"agent-a");
 assert.equal((await write("login",{password,onboardingCode:"agent-b-onboarding-code"})).status,200);
 assert.equal(assigned.get("email:"+user.id)?.agent_id,"agent-a");
 assert.equal(calls.some(([,data])=>Object.hasOwn(data,"onboardingCode")),false);
 assert.equal(sql.prepare("SELECT adult_assurance_status FROM members WHERE id=?").get("email:"+user.id).adult_assurance_status,"unverified");
});

function recruitmentFixture(t){
 const fixture=setup(),{sql,env}=fixture;
 t.after(()=>sql.close());
 for(const f of ["staged/agent-credit-ledger.sql","staged/agent-applications.sql","staged/website-topups.sql","staged/agent-onboarding-aliases.sql","staged/agent-signup-provenance.sql"])
  sql.exec(readFileSync(new URL("../database/"+f,import.meta.url),"utf8"));
 env.WEBSITE_AGENT_WORKSPACE_ENABLED="true";
 sql.exec(`INSERT INTO members(id,status) VALUES ('agent-a','active'),('agent-b','active'),('founder','active');
 INSERT INTO staged_founder_roles(member_id) VALUES ('founder');
 INSERT INTO staged_agent_applications(member_id,display_name) VALUES ('agent-a','Agent A'),('agent-b','Agent B');
 UPDATE staged_agent_applications SET state='approved',referral_code='agent-a-onboarding-code',decided_by='founder',decided_at=datetime('now') WHERE member_id='agent-a';
 UPDATE staged_agent_applications SET state='approved',referral_code='agent-b-onboarding-code',decided_by='founder',decided_at=datetime('now') WHERE member_id='agent-b';`);
 Object.assign(env,{AGENT_SIGNUP_PROVENANCE_SCHEMA:"ready",AGENT_SIGNUP_PROVENANCE:"approved"});
 return fixture;
}
const readProof=(sql)=>sql.prepare("SELECT member_id,agent_id,consent_version,source FROM agent_signup_provenance").all().map(row=>({...row}));
test("optional verified email signup evidence is atomic, immutable, private and revocable",async t=>{
 const {sql,env,write,get,calls}=recruitmentFixture(t);
 const onboardingCode="agent-a-onboarding-code";
 assert.equal((await write("signup",{password,onboardingCode,recruitmentConsent:true})).status,200);
 assert.deepEqual(readProof(sql),[]);
 const confirmed=await write("confirm",{code,onboardingCode,recruitmentConsent:true});
 assert.equal(confirmed.status,200);
 const cookie=confirmed.headers.get("set-cookie").split(";")[0];
 const memberId="email:"+user.id;
 const proof=[{member_id:memberId,agent_id:"agent-a",consent_version:1,source:"verified_email_signup"}];
 assert.deepEqual(readProof(sql),proof);
 assert.throws(()=>sql.prepare("UPDATE agent_signup_provenance SET agent_id='agent-b'").run(),/immutable/);
 assert.equal((await write("login",{password,onboardingCode:"agent-b-onboarding-code",recruitmentConsent:true})).status,200);
 assert.deepEqual(readProof(sql),proof);
 assert.equal(calls.some(([,data])=>Object.hasOwn(data,"recruitmentConsent")),false);
 assert.equal((await readSignupProof({env,request:new Request(origin+"/api/agent-signup-provenance")})).status,401);
 assert.deepEqual(await (await readSignupProof({env,request:get(cookie)})).json(),{recorded:true});
 const action=(body,requestOrigin=origin)=>removeSignupProof({env,request:new Request(origin+"/api/agent-signup-provenance",{method:"POST",headers:{cookie,origin:requestOrigin,"content-type":"application/json"},body:JSON.stringify(body)})});
 assert.equal((await action({action:"withdraw",memberId:"agent-b"})).status,400);
 assert.equal((await action({action:"withdraw"},"https://elsewhere.example")).status,403);
 delete env.AGENT_SIGNUP_PROVENANCE;
 assert.deepEqual(await (await action({action:"withdraw"})).json(),{recorded:false});
 assert.deepEqual(readProof(sql),[]);
 assert.equal(sql.prepare("SELECT agent_id FROM referral_credit_members WHERE member_id=?").get(memberId).agent_id,"agent-a");
 env.AGENT_SIGNUP_PROVENANCE="approved";
 assert.equal((await write("login",{password,onboardingCode,recruitmentConsent:true})).status,200);
 assert.deepEqual(readProof(sql),[],"revoked proof cannot be reconstructed");
});
for(const scenario of ["declined","disabled","wrong-type","invalid-link","later-login"]){
 test("no recruitment inference when "+scenario,async t=>{
  const {sql,env,write,state}=recruitmentFixture(t);
  let onboardingCode="agent-a-onboarding-code",recruitmentConsent=true;
  if(scenario==="disabled")delete env.AGENT_SIGNUP_PROVENANCE;
  if(scenario==="declined")recruitmentConsent=false;
  if(scenario==="wrong-type")recruitmentConsent="true";
  if(scenario==="invalid-link")onboardingCode="not-approved-link";
  if(scenario==="later-login"){
    state.confirmed=true;
    assert.equal((await write("login",{password,onboardingCode,recruitmentConsent:true})).status,200);
  }else{
    assert.equal((await write("confirm",{code,onboardingCode,recruitmentConsent})).status,200);
  }
  assert.deepEqual(readProof(sql),[]);
  if(scenario!=="invalid-link")assert.equal(sql.prepare("SELECT count(*) n FROM referral_credit_members").get().n,1);
 });
}
test("member invites apply at first signup only and never overwrite the original attribution",async()=>{
 const {sql,env,write}=setup();
 sql.exec(readFileSync(new URL("../database/staged/member-invitations.sql",import.meta.url),"utf8"));
 env.MEMBER_INVITES_PREVIEW="enabled";
 for(const id of ["a","b"]){
  sql.prepare("INSERT INTO members(id,status) VALUES(?,'active')").run(id);
  sql.prepare("INSERT INTO member_invite_codes VALUES(?,?)").run(id,id.repeat(32));
 }
 assert.equal((await write("signup",{password,invite:"a".repeat(32)})).status,200);
 assert.equal((await write("confirm",{code,invite:"a".repeat(32)})).status,200);
 assert.equal((await write("login",{password,invite:"b".repeat(32)})).status,200);
 assert.deepEqual(sql.prepare("SELECT inviter_id FROM member_invitations").all().map(x=>x.inviter_id),["a"]);
});

test("new web members can save gender, biography and matching interests without activating discovery",async t=>{
 const {sql,env,get,write}=setup();t.after(()=>sql.close());
 const confirmed=await write("confirm",{code});
 const cookie=confirmed.headers.get("set-cookie").split(";")[0];
 const post=body=>saveProfile({env,request:new Request(origin+"/api/me",{method:"POST",headers:{cookie,origin,"content-type":"application/json"},body:JSON.stringify(body)})});
 const data={name:"Fixture contestant",age:24,gender:"female",city:"Lagos",bio:"I enjoy books and meeting people.",intents:["friends"],discoverable:true};
 assert.equal((await post({...data,gender:"invalid"})).status,400);
 assert.equal((await post(data)).status,200);
 const member=await (await me({env,request:get(cookie)})).json();
 assert.equal(member.profile.gender,"female");
 assert.equal(member.profile.bio,data.bio);
 assert.deepEqual(member.intents,["friends"]);
 assert.equal(member.profile.visibility,"hidden");
 assert.equal(member.ageAssurance,"unverified");
 assert.equal((await post({...data,gender:undefined,discoverable:false})).status,200);
 assert.equal((await (await me({env,request:get(cookie)})).json()).profile.gender,"female");
});
