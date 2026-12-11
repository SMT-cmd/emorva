import test from "node:test";
import assert from "node:assert/strict";
import {createHmac} from "node:crypto";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {binding} from "./helpers/d1-sqlite.js";
import {emailCookie,emailSession} from "../functions/_lib/email-signin.js";
import {onRequestGet as get,onRequestPost as post} from "../functions/api/telegram-account-link.js";
import {onRequestPost as telegram} from "../functions/api/telegram-web-signin.js";
import {onRequestGet as me} from "../functions/api/me.js";

const origin="https://emorva.example";
const bot="fixture-key";
const signup={
 id:"df71e73e-8803-4a4b-a22b-8870bb676caa",
 email_confirmed_at:"2026-01-01T00:00:00Z"
};
const signed=(id,start,age=0)=>{
 const fields=new URLSearchParams({
  auth_date:String(Math.floor(Date.now()/1000)-age),
  user:JSON.stringify({id,first_name:"Same Fixture Name"}),
  ...(start?{start_param:start}:{})
 });
 const key=createHmac("sha256","WebAppData").update(bot).digest();
 const check=[...fields].map(([key,value])=>key+"="+value).sort().join("\n");
 fields.set("hash",createHmac("sha256",key).update(check).digest("hex"));
 return "tma "+fields;
};
const readCookie=response=>response.headers.get("set-cookie").split(";")[0];
function fixture(){
 const db=new DatabaseSync(":memory:");
 for(const path of ["schema.sql","0002_member_features.sql","0003_connection_workflow.sql","staged/member-location.sql","staged/telegram-web-session.sql","staged/email-web-session.sql","staged/telegram-account-link.sql"]){
  db.exec(readFileSync(new URL("../database/"+path,import.meta.url),"utf8"));
 }
 const env={
  DB:binding(db),TELEGRAM_BOT_TOKEN:bot,TELEGRAM_WEB_SIGNIN_ENABLED:"true",
  EMAIL_SIGNIN_ENABLED:"true",EMORVA_AUTH_URL:"https://project.supabase.co",EMORVA_AUTH_PUBLISHABLE_KEY:"sb_publishable_fixture",
  TELEGRAM_ACCOUNT_LINK_ENABLED:"true",TELEGRAM_ACCOUNT_LINK_MINI_APP_URL:"https://t.me/EmorvaBot/staging"
 };
 const endpoint=origin+"/api/telegram-account-link";
 const getReq=headers=>new Request(endpoint,{headers});
 const read=async cookie=>(await get({env,request:getReq({cookie})})).json();
 const write=(action,options={},handler=post)=>handler({env,request:new Request(endpoint,{
  method:"POST",headers:{origin,"content-type":"application/json",...options.headers},
  body:JSON.stringify({action,...options.fields})
 })});
 const session=async(user=signup)=>emailCookie(await emailSession(env,user,{enroll:true})).split(";")[0];
 const issue=async cookie=>{
  const response=await write("issue",{headers:{cookie}});
  assert.equal(response.status,200);
  const destination=new URL((await response.json()).url);
  assert.equal(destination.origin+destination.pathname,env.TELEGRAM_ACCOUNT_LINK_MINI_APP_URL);
  return destination.searchParams.get("startapp");
 };
 const claim=(id,token,age=0)=>write("claim",{headers:{authorization:signed(id,token,age)}});
 const confirm=(cookie,pending)=>write("confirm",{headers:{cookie},fields:pending});
 return {db,env,getReq,read,write,session,issue,claim,confirm};
}

test("signed claim and explicit browser confirmation keep a single canonical member and wallet",async()=>{
 const {db,env,getReq,read,write,session,issue,claim,confirm}=fixture();
 try{
  const cookie=await session();
  const other=await session({...signup,id:"df71e73e-8803-4a4b-a22b-8870bb676cbb"});
  assert.equal((await write("issue")).status,401);
  assert.equal((await write("issue",{headers:{cookie,origin:"https://outside.example"}})).status,403);
  const obsolete=await issue(cookie);
  const token=await issue(cookie);
  assert.equal((await claim(501,obsolete)).status,409);
  assert.equal((await claim(501,token,301)).status,401);
  assert.equal((await write("claim",{headers:{authorization:signed(501)},fields:{token}})).status,409);
  const unclaimed=(await read(cookie)).pending;
  assert.equal((await confirm(cookie,{...unclaimed,telegramAccount:"501"})).status,409);
  assert.equal((await claim(501,token)).status,200);
  assert.equal((await claim(502,token)).status,409);
  const {pending}=await read(cookie);
  assert.equal(pending.telegramAccount,"501");
  assert.equal((await confirm(other,pending)).status,409);
  assert.equal((await confirm(cookie,{...pending,telegramAccount:"502"})).status,409);
  assert.equal((await confirm(cookie,pending)).status,200);
  assert.deepEqual(await read(cookie),{enabled:true,linked:true});
  assert.equal((await confirm(cookie,pending)).status,409);
  const browser=await (await me({env,request:getReq({cookie})})).json();
  const miniApp=await (await me({env,request:getReq({authorization:signed(501)})})).json();
  assert.equal(miniApp.id,browser.id);
  assert.equal(miniApp.ageAssurance,"unverified");
  assert.equal(db.prepare("SELECT count(*) n FROM wallets WHERE member_id=?").get(browser.id).n,1);
  assert.equal(db.prepare("SELECT count(*) n FROM members WHERE telegram_user_id='501'").get().n,1);
  const proof=await (await write("issue",{headers:{authorization:signed(501)}},telegram)).json();
  assert.equal((await write("redeem",{headers:{cookie},fields:proof},telegram)).status,409);
  const browserSession=await write("redeem",{fields:proof},telegram);
  assert.equal(browserSession.status,200);
  const both=cookie+"; "+readCookie(browserSession);
  const signout=await write("logout",{headers:{cookie:both}},telegram);
  assert.equal(signout.status,200);
  assert.equal(signout.headers.getSetCookie().length,2);
  assert.equal(db.prepare("SELECT count(*) n FROM email_web_sessions WHERE member_id=?").get(browser.id).n,0);
  assert.equal(db.prepare("SELECT count(*) n FROM telegram_web_sessions").get().n,0);
 }finally{db.close();}
});

test("linking expires, refuses conflicting member records and closes during the founder pilot",async()=>{
 const {db,env,getReq,read,write,session,issue,claim,confirm}=fixture();
 try{
  const cookie=await session();
  db.exec("INSERT INTO members(id,telegram_user_id) VALUES('conflict','501')");
  const conflict=await issue(cookie);
  assert.equal((await claim(501,conflict)).status,200);
  assert.equal((await confirm(cookie,(await read(cookie)).pending)).status,409);
  assert.equal(db.prepare("SELECT id FROM members WHERE telegram_user_id='501'").get().id,"conflict");
  const token=await issue(cookie);
  env.FOUNDER_TELEGRAM_USER_ID="503";
  assert.equal((await claim(503,token)).status,409);
  assert.equal((await claim(504,token)).status,200);
  const {pending}=await read(cookie);
  db.exec("UPDATE staged_telegram_account_links SET expires_at=1");
  assert.equal((await confirm(cookie,pending)).status,409);
  assert.equal((await read(cookie)).pending,null);
  env.TELEGRAM_FOUNDER_PILOT_ONLY="true";
  assert.equal((await write("issue",{headers:{cookie}})).status,404);
  assert.deepEqual(await (await get({env,request:getReq({cookie})})).json(),{enabled:false});
 }finally{db.close();}
});
