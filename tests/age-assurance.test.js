import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import test from "node:test";
import {onRequestGet,onRequestPost} from "../functions/api/age-assurance.js";
import {issueHandoff,redeemHandoff,webCookie} from "../functions/_lib/telegram-web-session.js";
import {binding} from "./helpers/d1-sqlite.js";

const origin="https://emorva.test";
const provider="https://assurance.test";

test("adult matching unlocks only for the website member whose trusted provider attempt passed",async t=>{
 const db=new DatabaseSync(":memory:");
 t.after(()=>db.close());
 for(const file of ["schema.sql","0002_member_features.sql","staged/telegram-web-session.sql","staged/member-age-assurance.sql"]){
  db.exec(readFileSync(new URL("../database/"+file,import.meta.url),"utf8"));
 }
 let calls=[],wrongAttempt=false,launchUrl=provider+"/verify",decision="pending",over18=false,providerCapacity=false;
 const env={
  DB:binding(db),TELEGRAM_WEB_SIGNIN_ENABLED:"true",TELEGRAM_BOT_TOKEN:"synthetic",TELEGRAM_PUBLIC_SIGNUP_ENABLED:"true",
  AGE_ASSURANCE_ENABLED:"true",AGE_ASSURANCE_PROVIDER_ORIGIN:provider,
  AGE_ASSURANCE_PROVIDER:{async fetch(request){
   const {attemptId,minimumAge,expiresAt}=await request.json();
   assert.equal(minimumAge,18);
   assert.ok(expiresAt>Date.now()/1000);
   assert.match(attemptId,/^[a-f0-9-]{36}$/);
   const path=new URL(request.url).pathname;
   calls.push({path,attemptId});
   if(providerCapacity)return Response.json({error:"provider details must stay private"},{status:429});
   return Response.json({attemptId:wrongAttempt?"different":attemptId,url:launchUrl,decision,ageAtLeast18:over18});
  }},
 };
 async function cookie(telegramId){
  const {code,pin}=await issueHandoff(env,telegramId);
  return webCookie(await redeemHandoff(env,code,pin)).split(";")[0];
 }
 const alice=await cookie("101"),bob=await cookie("102");
 const member=id=>({...db.prepare("SELECT status,adult_assurance_status FROM members WHERE telegram_user_id=?").get(id)});
 const get=(cookie,config=env)=>onRequestGet({env:config,request:new Request(origin+"/api/age-assurance",{headers:{cookie}})});
 const post=(cookie,action,headers={},config=env)=>onRequestPost({env:config,request:new Request(origin+"/api/age-assurance",{
  method:"POST",headers:{cookie,origin,"content-type":"application/json",...headers},
  body:JSON.stringify({action,age:27,decision:"passed",ageAtLeast18:true}),
 })});

 const {AGE_ASSURANCE_ENABLED:flag,...defaultConfig}=env;
 for(const config of [env,defaultConfig]){
  assert.deepEqual(await (await get(alice,config)).json(),{enabled:true,state:"unverified"});
 }
 // An alternate host previously opened ProofAge even though its fixed return
 // went to a different hostname which cannot receive the member's cookie.
 const canonical={...env,AGE_ASSURANCE_CANONICAL_ORIGIN:"https://main.emorva.test"};
 const mainAgeLink="https://main.emorva.test/app?view=profile#age-verification";
 assert.deepEqual(await (await get(alice,canonical)).json(),{enabled:true,state:"unverified",canonicalStartUrl:mainAgeLink});
 const wrongHost=await post(alice,"begin",{},canonical);
 assert.equal(wrongHost.status,409);
 assert.equal((await wrongHost.json()).canonicalStartUrl,mainAgeLink);
 assert.equal(db.prepare("SELECT count(*) AS n FROM member_age_assurance_attempts").get().n,0);
 assert.deepEqual(await (await post(alice,"check",{},canonical)).json(),{state:"expired"});
 const alreadyCanonical={...env,AGE_ASSURANCE_CANONICAL_ORIGIN:origin};
 assert.deepEqual(await (await get(alice,alreadyCanonical)).json(),{enabled:true,state:"unverified"});
 assert.equal((await get(alice,{...env,AGE_ASSURANCE_CANONICAL_ORIGIN:"http://main.emorva.test"})).status,503);
 const off={...env,AGE_ASSURANCE_ENABLED:"false"};
 assert.deepEqual(await (await get(alice,off)).json(),{enabled:false});
 assert.equal((await post(alice,"begin",{},off)).status,404);
 for(const config of [defaultConfig,env].map(c=>({...c,AGE_ASSURANCE_PROVIDER:undefined}))){
  assert.deepEqual(await (await get(alice,config)).json(),{enabled:true,mode:"declaration"});
  assert.equal((await get("",config)).status,401);
  assert.equal((await post(alice,"begin",{},config)).status,503);
 }
 for(const config of [
  {...env,AGE_ASSURANCE_PROVIDER_ORIGIN:"http://assurance.test"},
  {...env,AGE_ASSURANCE_ENABLED:"typo"},
 ]){
  assert.equal((await get(alice,config)).status,503);
  assert.equal((await post(alice,"begin",{},config)).status,503);
 }
 assert.equal((await post(alice,"begin",{origin:"https://another.test"})).status,403);
 assert.equal((await post(alice,"begin",{authorization:"tma synthetic"})).status,401);
 assert.equal(calls.length,0);
 providerCapacity=true;
 const capped=await post(alice,"begin");
 assert.equal(capped.status,429);
 assert.deepEqual(await capped.json(),{error:"Age verification has reached capacity. Try again later."});
 assert.deepEqual(member("101"),{status:"pending",adult_assurance_status:"unverified"});
 providerCapacity=false;
 calls=[];
 launchUrl="https://other.test/verify";
 assert.equal((await post(alice,"begin")).status,503);
 launchUrl=provider+"/verify";
 assert.deepEqual(await (await post(alice,"begin",{},defaultConfig)).json(),{state:"pending",url:launchUrl});
 assert.equal(calls[0].attemptId,calls[1].attemptId,"Retry reuses the same provider attempt");
 assert.deepEqual(await (await post(bob,"check")).json(),{state:"expired"});
 assert.deepEqual(await (await post(alice,"check",{},canonical)).json(),{state:"pending"});
 assert.deepEqual(member("101"),{status:"pending",adult_assurance_status:"unverified"});
 decision="passed";
 assert.equal((await post(alice,"check")).status,503,"A generic provider success cannot prove age");
 over18=true;wrongAttempt=true;
 assert.equal((await post(alice,"check")).status,503);
 wrongAttempt=false;
 const results=await Promise.all([post(alice,"check"),post(alice,"check")]);
 for(const result of results)assert.deepEqual(await result.json(),{state:"passed"});
 assert.deepEqual(member("101"),{status:"active",adult_assurance_status:"passed"});
 assert.deepEqual(member("102"),{status:"pending",adult_assurance_status:"unverified"});

 await post(bob,"begin");
 db.exec("UPDATE member_age_assurance_attempts SET expires_at=0 WHERE member_id=(SELECT id FROM members WHERE telegram_user_id='102')");
 assert.deepEqual(await (await post(bob,"check")).json(),{state:"expired"});
 assert.deepEqual(await (await get(bob)).json(),{enabled:true,state:"expired"});
 assert.deepEqual(member("102"),{status:"pending",adult_assurance_status:"unverified"});
});
