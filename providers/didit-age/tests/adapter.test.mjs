import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import test from "node:test";
import {binding} from "../../../tests/helpers/d1-sqlite.js";
import {handle} from "../src/index.mjs";
const at=Date.parse("2026-12-11T12:00:00Z")/1000;
const workflow="aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", session="bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const attempt="cccccccc-cccc-cccc-cccc-cccccccccccc", token="La8uC0EzWbyq";
function fixture(t,mode="live"){
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 db.exec(readFileSync(new URL("../schema.sql",import.meta.url),"utf8"));
 const env={DIDIT_AGE_ADAPTER_ENABLED:"true",DIDIT_AGE_DB:binding(db),DIDIT_API_KEY:"fixture_test_key",
  DIDIT_MODE:mode,DIDIT_WORKFLOW_ID:workflow,DIDIT_WORKFLOW_VERSION:"3",DIDIT_FREE_ONLY_CONFIRMED:"true"};
 const expected={attemptId:attempt,expiresAt:at+1200,minimumAge:18};
 const state={status:"Approved",session_kind:"user",session_id:session,workflow_id:workflow,vendor_data:attempt,environment:mode,
  features:["ID_VERIFICATION","LIVENESS","FACE_MATCH"],status_override:null,
  id_verifications:[{status:"Approved",verification_method:"document",assurance:"documentary",date_of_birth:"2008-12-11",
    document_number:"sensitive fixture",full_name:"Sample Member",front_image:"https://images.example/document"}],
  liveness_checks:[{status:"Approved",reference_image:"https://images.example/face"}],face_matches:[{status:"Approved"}]};
 let starts=0;
 const fake=async(url,options)=>{
  assert.equal(options.redirect,"manual");
  assert.equal(options.headers["x-api-key"],env.DIDIT_API_KEY);
  assert.equal(url.startsWith("https://verification.didit.me/"),true);
  if(options.method==="GET"){
   assert.equal(url,"https://verification.didit.me/v3/session/"+session+"/decision/");
   return Response.json(state);
  }
  starts++;
  const input=JSON.parse(options.body);
  assert.equal(options.headers["Idempotency-Key"],"emorva-adult-v1-"+input.vendor_data);
  assert.deepEqual(input,{workflow_id:workflow,vendor_data:input.vendor_data,session_expiration_time:3600,...(mode==="sandbox"?{sandbox_scenario:"approve"}:{})});
  return Response.json({session_id:session,session_token:token,workflow_id:workflow,workflow_version:3,vendor_data:input.vendor_data,
    url:"https://verify.didit.me/session/"+token},{status:201});
 };
 const req=(path,patch={},origin="https://age-assurance.internal")=>new Request(origin+path,
  {method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({...expected,...patch})});
 const call=(path,patch={},override=env,fetcher=fake,when=at)=>handle(req(path,patch),override,fetcher,when);
 return {db,env,state,fake,call,req,starts:()=>starts};
}
test("live trusted document, liveness and face match reduce to one result without storing or returning sensitive fields",async t=>{
 const {db,call}=fixture(t);
 const live=await call("/begin");
 assert.equal(live.status,200);
 assert.deepEqual(await live.json(),{attemptId:attempt,url:"https://verify.didit.me/session/"+token});
 const replay=await call("/begin");assert.equal(replay.status,200);
 const check=await call("/check");
 assert.deepEqual(await check.json(),{attemptId:attempt,decision:"passed",ageAtLeast18:true});
 const rows=db.prepare("SELECT * FROM didit_age_sessions").all();
 assert.equal(rows.length,1);
 const storage=JSON.stringify(rows);
 for(const prohibited of [token,"2008-12-11","Sample Member","sensitive fixture","images.example"])assert.equal(storage.includes(prohibited),false);
});
test("under-18, ambiguous checks, wrong binding, estimates and manual overrides cannot pass",async t=>{
 const {state,call}=fixture(t);
 assert.equal((await call("/check")).status,404);
 assert.equal((await call("/begin")).status,200);
 for(const input of ["2008-12-12","2008-02-30","not-a-date"]){
  state.id_verifications[0].date_of_birth=input;
  assert.deepEqual(await (await call("/check")).json(),{attemptId:attempt,decision:"failed"});
 }
 state.id_verifications[0].date_of_birth="2000-01-01";
 state.face_matches=[];
 assert.equal((await (await call("/check")).json()).decision,"failed");
 state.face_matches=[{status:"Approved"}];
 state.status_override={source:"manual"};
 assert.equal((await (await call("/check")).json()).decision,"failed");
 state.status_override=null;
 state.features.push("AGE_ESTIMATION");
 assert.equal((await (await call("/check")).json()).decision,"failed");
 state.features.pop();
 state.status="In Review";
 assert.equal((await (await call("/check")).json()).decision,"pending");
 state.status="Declined";
 assert.equal((await (await call("/check")).json()).decision,"failed");
 state.status="Approved";
 state.vendor_data="different attempt";
 assert.equal((await call("/check")).status,503);
 state.vendor_data=attempt;
 state.environment="sandbox";
 assert.equal((await call("/check")).status,503);
 assert.equal((await call("/check",{},undefined,undefined,at+1201)).status,400);
});
test("sandbox approvals never allocate proof and unconfigured, public or malformed requests never contact provider",async t=>{
 const {env,call,req,fake,starts}=fixture(t,"sandbox");
 assert.equal((await handle(req("/begin",{},"https://public.example"),env,fake,at)).status,404);
 assert.equal((await call("/begin",{result:"passed"})).status,400);
 assert.equal((await call("/begin",{}, {...env,DIDIT_MODE:"live",DIDIT_FREE_ONLY_CONFIRMED:"false"})).status,503);
 assert.equal(starts(),0);
 assert.equal((await call("/begin")).status,200);
 assert.deepEqual(await (await call("/check")).json(),{attemptId:attempt,decision:"pending"});
});
test("live rolling budget is a hard pre-call cap and upstream prepaid exhaustion never approves",async t=>{
 const {db,call,env,starts}=fixture(t);
 for(let i=0;i<20;i++){
  const id=String(i).padStart(8,"0")+"-aaa1-4aa1-8aa1-aaaaaaaaaaaa";
  db.prepare("INSERT INTO didit_age_sessions(attempt_id,expires_at,created_at,workflow_id,workflow_version,mode) VALUES (?,?,?,?,?,?)")
    .run(id,at-60,at-120,workflow,3,"live");
 }
 assert.equal((await call("/begin")).status,429);
 assert.equal(starts(),0);
 db.prepare("DELETE FROM didit_age_sessions WHERE attempt_id LIKE '00000000%'").run();
 assert.equal((await call("/begin",{},env,async()=>new Response(null,{status:402}))).status,429);
 assert.equal((await call("/check")).status,200);
 assert.equal((await (await call("/check")).json()).decision,"pending");
});
test("never reveals an unaudited workflow version or provider redirect and doesn't follow upstream redirects",async t=>{
 const {call,env}=fixture(t);
 const upstream=async()=>Response.json({session_id:session,session_token:token,workflow_id:workflow,workflow_version:2,vendor_data:attempt,
 url:"https://bad.example/session/"+token});
 assert.equal((await call("/begin",{},env,upstream)).status,503);
 assert.equal((await call("/begin",{},env,async()=>new Response(null,{status:302,headers:{location:"https://bad.example/"}}))).status,503);
 assert.equal((await call("/begin",{},env,async()=>Response.json({session_id:session,session_token:token,workflow_id:workflow,
 workflow_version:3,vendor_data:attempt,url:"https://verify.didit.me.evil.example/session/"+token}))).status,503);
});
