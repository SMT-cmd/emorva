import {test} from "node:test";
import assert from "node:assert/strict";
import {createHmac} from "node:crypto";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {binding} from "./helpers/d1-sqlite.js";
import {getTelegramFounder} from "../functions/_lib/telegram-web-session.js";
import {onRequestGet as get,onRequestPost as post} from "../functions/api/telegram-web-signin.js";
import {onRequestGet as resolveOnboardingLink} from "../functions/a/[alias].js";
import {onRequestGet as me} from "../functions/api/me.js";

const origin="https://emorva.example";
const bot="fixture-only";
const epoch=()=>Math.floor(Date.now()/1000);
function signed(id,date=epoch()){
 const query=new URLSearchParams({auth_date:String(date),user:JSON.stringify({id,first_name:"Fixture"})});
 const fields=[...query].map(([k,v])=>k+"="+v).sort().join("\n");
 query.set("hash",createHmac("sha256",createHmac("sha256","WebAppData").update(bot).digest()).update(fields).digest("hex"));
 return "tma "+query.toString();
}
function boot(){
 const sql=new DatabaseSync(":memory:");
 for(const path of ["schema.sql","0002_member_features.sql","0003_connection_workflow.sql","staged/member-location.sql","staged/agent-credit-ledger.sql","staged/telegram-web-session.sql"])sql.exec(readFileSync(new URL("../database/"+path,import.meta.url),"utf8"));
 const env={DB:binding(sql),TELEGRAM_BOT_TOKEN:bot,TELEGRAM_WEB_SIGNIN_ENABLED:"true",TELEGRAM_PUBLIC_SIGNUP_ENABLED:"true"};
 const req=headers=>new Request(origin+"/api/telegram-web-signin",{headers});
 const write=(data,headers={})=>post({env,request:new Request(origin+"/api/telegram-web-signin",{method:"POST",headers:{origin,"content-type":"application/json",...headers},body:JSON.stringify(data)})});
 const issue=async id=>(await (await write({action:"issue"},{authorization:signed(id)} )).json());
 const redeem=async proof=>{const response=await write({action:"redeem",...proof});assert.equal(response.status,200);assert.match(response.headers.get("set-cookie"),/Secure; HttpOnly; SameSite=Strict/);return response.headers.get("set-cookie").split(";")[0];};
 return {sql,env,write,issue,redeem,req};
}

test("signed Mini App switches to the same website account without age or payment changes",async()=>{
 const {sql,env,write,issue,redeem,req}=boot();
 assert.equal((await write({action:"issue"},{authorization:signed(1234,epoch()-301)})).status,401);
 assert.equal((await write({action:"issue"},{authorization:signed(1234).replace("1234","1235")})).status,401);
 const proof=await issue(1234);
 assert.equal((await write({action:"redeem",...proof},{origin:"https://another.example"})).status,403);
 assert.equal((await write({action:"redeem",code:proof.code,pin:"not-the-pin"})).status,401);
 const cookie=await redeem(proof);
 assert.equal((await write({action:"redeem",...proof})).status,401);
 assert.deepEqual(await (await get({env,request:req({cookie})})).json(),{enabled:true,signedIn:true});
 const member=await (await me({env,request:req({cookie})})).json();
 assert.equal(member.id,sql.prepare("SELECT id FROM members WHERE telegram_user_id='1234'").get().id);
 assert.equal(member.status,"pending");assert.equal(member.ageAssurance,"unverified");
 assert.equal((await write({action:"logout"},{cookie})).status,200);
 assert.equal((await (await get({env,request:req({cookie})})).json()).signedIn,false);
});

test("new public Telegram registration defaults closed while existing signed members can return",async t=>{
 const {sql,env,write,issue,redeem,req}=boot();
 t.after(()=>sql.close());
 delete env.TELEGRAM_PUBLIC_SIGNUP_ENABLED;
 assert.equal((await write({action:"issue"},{authorization:signed(1234)})).status,403);
 assert.equal((await me({env,request:req({authorization:signed(1234)})})).status,403);
 assert.equal(sql.prepare("SELECT count(*) n FROM members").get().n,0);
 sql.exec("INSERT INTO members(id,telegram_user_id) VALUES ('returning','1234')");
 const cookie=await redeem(await issue(1234));
 assert.equal((await (await me({env,request:req({cookie})})).json()).id,"returning");
});

test("expired and suspended accounts stay locked; only a configured role can open Founder",async()=>{
 const {sql,env,write,issue,redeem,req}=boot();
 const expired=await issue(4567);
 sql.exec("UPDATE telegram_web_handoffs SET expires_at=0");
 assert.equal((await write({action:"redeem",...expired})).status,401);
 const cookie=await redeem(await issue(4567));
 const outsider=await redeem(await issue(9999));
 env.FOUNDER_TELEGRAM_SIGNIN_ENABLED="true";
 env.FOUNDER_TELEGRAM_USER_ID="4567";
 assert.equal(await getTelegramFounder(req({cookie}),env),null);
 sql.exec("UPDATE members SET status='active' WHERE telegram_user_id='4567'; INSERT INTO staged_founder_roles(member_id) SELECT id FROM members WHERE telegram_user_id='4567'");
 assert.ok(await getTelegramFounder(req({cookie}),env));
 assert.equal(await getTelegramFounder(req({cookie:outsider}),env),null);
 sql.exec("UPDATE members SET status='suspended' WHERE telegram_user_id='4567'");
 assert.equal(await getTelegramFounder(req({cookie}),env),null);
 assert.equal((await (await get({env,request:req({cookie})})).json()).signedIn,false);
});

test("founder-only pilot stops public creation, invalidates pre-pilot links and requires audited pairing for founder access",async()=>{
 const {sql,env,write,issue,req}=boot();
 const pending=await issue(9999);
 env.TELEGRAM_FOUNDER_PILOT_ONLY="true";
 env.FOUNDER_TELEGRAM_SIGNIN_ENABLED="true";
 assert.equal((await write({action:"issue"},{authorization:signed(2010)})).status,403);
 assert.equal((await me({env,request:req({authorization:signed(2010)})})).status,403);
 assert.equal(sql.prepare("SELECT count(*) n FROM members WHERE telegram_user_id='2010'").get().n,0);
 env.FOUNDER_TELEGRAM_USER_ID="4567";
 assert.equal((await write({action:"redeem",...pending})).status,401);
 const founder=await issue(4567);
 sql.exec("UPDATE members SET status='active' WHERE telegram_user_id='4567'; INSERT INTO staged_founder_roles(member_id) SELECT id FROM members WHERE telegram_user_id='4567'");
 const response=await write({action:"redeem",...founder});
 assert.equal(response.status,200);
 assert.equal((await response.json()).workspace,"member");
});


test("a short onboarding link reaches signed Telegram registration and can only assign the first agent",async t=>{
 const {sql,env,write}=boot();
 t.after(()=>sql.close());
 for(const f of ["staged/agent-applications.sql","staged/website-topups.sql","staged/agent-onboarding-aliases.sql"])
  sql.exec(readFileSync(new URL("../database/"+f,import.meta.url),"utf8"));
 env.WEBSITE_AGENT_WORKSPACE_ENABLED="true";
 sql.exec(`INSERT INTO members(id,status) VALUES ('agent-a','active'),('agent-b','active'),('founder','active');
 INSERT INTO staged_founder_roles(member_id) VALUES ('founder');
 INSERT INTO staged_agent_applications(member_id,display_name) VALUES ('agent-a','Agent A'),('agent-b','Agent B');
 UPDATE staged_agent_applications SET state='approved',referral_code='agent-a-onboarding-code',decided_by='founder',decided_at=datetime('now') WHERE member_id='agent-a';
 UPDATE staged_agent_applications SET state='approved',referral_code='agent-b-onboarding-code',decided_by='founder',decided_at=datetime('now') WHERE member_id='agent-b';`);
 const resolve=async id=>{
  const alias=sql.prepare("SELECT alias FROM agent_onboarding_aliases WHERE agent_id=?").get(id).alias;
  const redirect=await resolveOnboardingLink({env,params:{alias}});
  return new URL(redirect.headers.get("location"),origin).searchParams.get("join");
 };
 const token=await resolve("agent-a");
 assert.match("https://t.me/EmorvaBot?start=join_"+token,/start=join_agent-a-onboarding-code$/);
 assert.equal((await write({action:"issue",onboardingCode:token},{authorization:signed(2468)})).status,200);
 const assigned=sql.prepare("SELECT agent_id FROM referral_credit_members l JOIN members m ON m.id=l.member_id WHERE m.telegram_user_id='2468'");
 assert.equal(assigned.get()?.agent_id,"agent-a");
 assert.equal((await write({action:"issue",onboardingCode:await resolve("agent-b")},{authorization:signed(2468)})).status,200);
 assert.equal(assigned.get()?.agent_id,"agent-a");
});
