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
 for(const f of ["schema.sql","0002_member_features.sql","staged/free-availability.sql","staged/telegram-web-session.sql","staged/email-web-session.sql"]){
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
