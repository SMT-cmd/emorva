import test from "node:test";
import assert from "node:assert/strict";
import {createHmac} from "node:crypto";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {binding} from "./helpers/d1-sqlite.js";
import {emailCookie,emailSession} from "../functions/_lib/email-signin.js";
import {onRequestGet as get,onRequestPost as post} from "../functions/api/telegram-account-link.js";
import {onRequestPost as webhook} from "../functions/api/telegram/webhook.js";
import {onRequestPost as telegram} from "../functions/api/telegram-web-signin.js";
import {onRequestGet as me,onRequestPost as saveProfile} from "../functions/api/me.js";
import {onRequestPost as search} from "../functions/api/search.js";
import {onRequestPost as introduce} from "../functions/api/introductions.js";
import {onRequestPost as decide} from "../functions/api/introduction-decision.js";
import {onRequestPost as postAvailability} from "../functions/api/availability.js";
import {onRequestPost as postFreeAvailability} from "../functions/api/free-availability.js";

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
 for(const path of ["schema.sql","0002_member_features.sql","0003_connection_workflow.sql","staged/member-location.sql","staged/telegram-web-session.sql","staged/email-web-session.sql","staged/telegram-account-link.sql","staged/telegram-account-link-reservation.sql"]){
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
  const result=await response.json();
  assert.equal(result.id,(await read(cookie)).pending.id);
  const destination=new URL(result.url);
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
  const telegramOnly=readCookie(browserSession);
  assert.deepEqual(await read(telegramOnly),{enabled:true,linked:true});
  assert.equal((await write("issue",{headers:{cookie:telegramOnly}})).status,401);
  assert.equal((await get({env,request:getReq({cookie:other+"; "+telegramOnly})})).status,409);
  const both=cookie+"; "+telegramOnly;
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

test("bot fallback validates private webhook sender, signed Telegram consent, and original browser approval",async t=>{
 const {db,env,getReq,read,write,session,confirm}=fixture();
 t.after(()=>db.close());
 const sends=[];
 t.mock.method(globalThis,"fetch",async(url,options)=>{
  assert.match(url,/^https:\/\/api\.telegram\.org\/botfixture-key\/sendMessage$/);
  assert.equal(options.method,"POST");
  sends.push(JSON.parse(options.body));
  return Response.json({ok:true});
 });
 Object.assign(env,{TELEGRAM_ACCOUNT_LINK_MINI_APP_URL:undefined,TELEGRAM_WEBHOOK_SECRET:"fixture-webhook-secret",
  TELEGRAM_ACCOUNT_LINK_BOT_FALLBACK_ENABLED:"true"});
 const cookie=await session();
 const other=await session({...signup,id:"df71e73e-8803-4a4b-a22b-8870bb676cbb"});
 const start=async cookie=>{
  const response=await write("issue",{headers:{cookie}});
  assert.equal(response.status,200);
  assert.equal(response.headers.get("cache-control"),"no-store");
  assert.equal(response.headers.get("referrer-policy"),"no-referrer");
  const dest=new URL((await response.json()).url);
  assert.equal(dest.origin+dest.pathname,"https://t.me/EmorvaBot");
  assert.equal(dest.searchParams.has("startapp"),false);
  const token=dest.searchParams.get("start");
  assert.match(token,/^link_[A-Za-z0-9_-]{43}$/);
  return token;
 };
 const delivered=(token,userId,message={},secret=env.TELEGRAM_WEBHOOK_SECRET)=>webhook({
  env,request:new Request(origin+"/api/telegram/webhook",{method:"POST",
  headers:{"content-type":"application/json","X-Telegram-Bot-Api-Secret-Token":secret},
  body:JSON.stringify({message:{message_id:41,chat:{id:userId,type:"private"},from:{id:userId,is_bot:false},text:"/start "+token,...message}})})
 });
 const signedClaim=(id,proofAge=0)=> write("claimBot",{headers:{authorization:signed(id,undefined,proofAge)}});
 assert.equal((await get({env,request:getReq({})})).status,401);
 env.EMORVA_WEB_ORIGIN="https://unapproved.invalid";
 assert.equal((await write("issue",{headers:{cookie}})).status,404);
 env.EMORVA_WEB_ORIGIN="https://emorva.afrinethub.com.ng";
 const token=await start(cookie);
 assert.equal((await signedClaim(501)).status,409,"signed auth without private delivery cannot claim");
 assert.equal((await delivered(token,501,{},"invalid")).status,403);
 assert.equal((await delivered(token,501,{chat:{id:501,type:"group"}})).status,200);
 assert.equal((await delivered(token,501,{from:{id:502}})).status,200);
 assert.equal((await delivered(token,501,{from:{id:501,is_bot:true}})).status,200);
 assert.equal((await delivered(token,501,{forward_origin:{type:"hidden_user"}})).status,200);
 assert.equal(sends.length,0);
 const response=await delivered(token,501);
 assert.equal(response.status,200);
 assert.equal((await delivered(token,501)).status,200,"retry returns same private button");
 assert.equal(sends.length,2);
 for(const outbound of sends){
  assert.equal(outbound.chat_id,501);
  assert.deepEqual(outbound.reply_markup,{inline_keyboard:[[{text:"Confirm Telegram account",web_app:{url:"https://emorva.afrinethub.com.ng/app?entry=telegram-link"}}]]});
  assert.ok(!JSON.stringify(outbound).includes(token));
 }
 assert.equal((await read(cookie)).pending.telegramAccount,null,"bot receipt does not approve Telegram");
 const reserved=db.prepare("SELECT claimed_at,approved_at,claimed_telegram_id FROM staged_telegram_account_links").get();
 assert.deepEqual({...reserved},{claimed_at:null,approved_at:null,claimed_telegram_id:"501"});
 const pending=(await read(cookie)).pending;
 assert.equal((await confirm(cookie,{...pending,telegramAccount:"501"})).status,409);
 assert.equal((await signedClaim(502)).status,409);
 assert.equal((await signedClaim(501,301)).status,401);
 assert.equal((await write("claimBot",{fields:{telegramId:"501"}})).status,401);
 const otherToken=await start(other);
 assert.equal((await delivered(otherToken,501)).status,200);
 assert.equal(sends.at(-1).reply_markup,undefined,"one Telegram user cannot create ambiguous pending links");
 assert.equal((await signedClaim(501)).status,200);
 assert.equal((await signedClaim(501)).status,409);
 assert.equal((await read(other)).pending.telegramAccount,null);
 const ready=(await read(cookie)).pending;
 assert.equal(ready.telegramAccount,"501");
 assert.equal((await confirm(other,ready)).status,409);
 assert.equal((await confirm(cookie,ready)).status,200);
 assert.equal((await confirm(cookie,ready)).status,409);
 assert.equal((await read(cookie)).linked,true);
 assert.equal(db.prepare("SELECT count(*) n FROM members WHERE telegram_user_id='501'").get().n,1);
 assert.equal((await delivered(otherToken,501)).status,200);
 assert.equal(sends.at(-1).reply_markup,undefined,"an existing member cannot be taken over");
 assert.match(sends.at(-1).text,/already linked to another Emorva account/);
 assert.ok(!JSON.stringify(sends.at(-1)).includes(otherToken));
 env.FOUNDER_TELEGRAM_USER_ID="503";
 assert.equal((await delivered(otherToken,503)).status,200);
 assert.equal(sends.at(-1).reply_markup,undefined);
 db.exec("UPDATE staged_telegram_account_links SET expires_at=1 WHERE approved_at IS NULL");
 assert.equal((await delivered(otherToken,504)).status,200);
 assert.equal(sends.at(-1).reply_markup,undefined);
 assert.equal((await signedClaim(504)).status,409);
});

test("staged onboarding keeps an unlinked profile private and requires linking for introductions, not verified browsing",async t=>{
 const {db,env,getReq,session,read,issue,claim,confirm}=fixture();
 t.after(()=>db.close());
 env.WEBSITE_CONNECTIONS_ENABLED="true";
 env.MEMBER_BLOCKING_GUARDS_REQUIRED="true";
 env.FREE_AVAILABILITY_ENABLED="true";
 for(const file of ["agent-credit-ledger","web-credit-spending","website-paid-workflow","website-credit-recovery",
  "operations-roles","telegram-media-consent","member-blocking","free-availability","website-two-payer-checkout","website-intro-exchange"]){
  db.exec(readFileSync(new URL("../database/staged/"+file+".sql",import.meta.url),"utf8"));
 }
 const a=await session(),b=await session({...signup,id:"df71e73e-8803-4a4b-a22b-8870bb676cbb"});
 db.exec("UPDATE members SET status='active',adult_assurance_status='passed'");
 const viewer="email:"+signup.id,peer="email:df71e73e-8803-4a4b-a22b-8870bb676cbb";
 const profile={name:"Fixture Adult",age:28,city:"Lagos",stateRegion:"Lagos",intents:["fwb"],discoverable:true};
 const call=(handler,cookie,body)=>handler({env,request:new Request(origin+"/api/fixture",{
  method:"POST",headers:{cookie,origin,"content-type":"application/json","idempotency-key":crypto.randomUUID()},
  body:JSON.stringify(body),
 })});
 const searchBody={state:"Lagos",intent:"fwb",minAge:18,maxAge:80};
 assert.equal((await call(saveProfile,a,profile)).status,200,"legacy state has no Telegram requirement");
 assert.equal((await call(saveProfile,b,profile)).status,200);
 assert.equal((await call(postAvailability,b,{intent:"fwb"})).status,200);
 assert.equal((await call(postFreeAvailability,b,{action:"start"})).status,200);
 const legacy=await call(search,a,searchBody);
 assert.equal(legacy.status,200);
 assert.equal((await legacy.json()).matches.length,1,"legacy search still includes an available unlinked member");
 const before=await (await me({env,request:getReq({cookie:a})})).json();
 assert.equal(before.telegramOnboarding,undefined);
 env.WEBSITE_INTRO_EXCHANGE_ENABLED="true";
 const staged=await (await me({env,request:getReq({cookie:a})})).json();
 assert.deepEqual(staged.telegramOnboarding,{linked:false});
 assert.equal(staged.telegram_user_id,undefined);
 assert.equal((await call(saveProfile,a,{...profile,discoverable:false})).status,200,"private profile remains editable");
 for(const [handler,body] of [[saveProfile,profile],[postAvailability,{intent:"fwb"}],
  [postFreeAvailability,{action:"start"}],[introduce,{recipientId:peer,intent:"fwb",confirmIntroduction:true}]]){
  const denied=await call(handler,a,body);
  assert.equal(denied.status,403);
  assert.match((await denied.json()).error,/Link Telegram/);
 }
 assert.equal(db.prepare("SELECT count(*) n FROM search_requests WHERE member_id=?").get(viewer).n,1);
 const browse=await call(search,a,searchBody);
 assert.equal(browse.status,200);
 assert.deepEqual((await browse.json()).matches,[],"unlinked targets remain private");
 const token=await issue(a);
 assert.equal((await claim(551,token)).status,200);
 assert.equal((await confirm(a,(await read(a)).pending)).status,200);
 assert.deepEqual((await (await me({env,request:getReq({cookie:a})})).json()).telegramOnboarding,{linked:true});
 assert.equal((await call(saveProfile,a,profile)).status,200,"existing linked member never has to repeat setup");
 const matches=await call(search,a,searchBody);
 assert.equal(matches.status,200);
 assert.deepEqual((await matches.json()).matches,[]);
 assert.equal((await call(introduce,a,{recipientId:peer,intent:"fwb",confirmIntroduction:true})).status,404);
 assert.equal((await call(postFreeAvailability,b,{action:"pause"})).status,200,"safety and withdrawal remain available");
 const targetToken=await issue(b);
 assert.equal((await claim(552,targetToken)).status,200);
 assert.equal((await confirm(b,(await read(b)).pending)).status,200);
 assert.equal((await call(postFreeAvailability,b,{action:"start"})).status,200);
 const linkedSearch=await call(search,a,searchBody);
 assert.equal(linkedSearch.status,200);
 assert.deepEqual((await linkedSearch.json()).matches.map(x=>x.id),[peer]);
 const created=await call(introduce,a,{recipientId:peer,intent:"fwb",confirmIntroduction:true});
 assert.equal(created.status,200);
 const {id}=await created.json();
 const accepted=await call(decide,b,{id,decision:"accept",confirmIntroduction:true});
 assert.equal(accepted.status,200);
 assert.equal((await accepted.json()).state,"both_accepted");
});
