import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {binding} from "./helpers/d1-sqlite.js";
import {emailCookie,emailSession} from "../functions/_lib/email-signin.js";
import {onRequestGet,onRequestPost} from "../functions/api/profile-review.js";
const origin="https://emorva.example";
const files=["schema.sql","0002_member_features.sql","0003_connection_workflow.sql","staged/agent-credit-ledger.sql","staged/agent-applications.sql","staged/email-web-session.sql","staged/founder-signin.sql","staged/telegram-web-session.sql","staged/telegram-account-link.sql","staged/telegram-founder-pairing.sql","staged/free-availability.sql","staged/telegram-media-consent.sql","staged/operations-roles.sql","staged/profile-media-moderation.sql","staged/web-credit-spending.sql","staged/website-paid-workflow.sql","staged/website-credit-recovery.sql","staged/member-blocking.sql","staged/member-age-assurance.sql","staged/member-age-declaration.sql","staged/member-media-scan.sql","staged/website-topups.sql","staged/agent-profile-review.sql"];
const subject=i=>"00000000-0000-4000-8000-"+String(i).padStart(12,"0");
async function setup(t){
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 for(const path of files)db.exec(readFileSync(new URL("../database/"+path,import.meta.url),"utf8"));
 const objects=new Map();
 const env={DB:binding(db),EMAIL_SIGNIN_ENABLED:"true",EMORVA_AUTH_URL:"https://fixture.supabase.co",EMORVA_AUTH_PUBLISHABLE_KEY:"sb_publishable_fixture",FOUNDER_SUPABASE_SIGNIN_ENABLED:"true",FOUNDER_SUPABASE_SUBJECT:subject(1),AGENT_PROFILE_REVIEW_ENABLED:"true",MEMBER_BLOCKING_GUARDS_REQUIRED:"true",
 PROFILE_MEDIA_SCANNER:{fetch:async()=>new Response(null,{status:204})},
 REVIEW_PHOTOS:{put:async(key,bytes)=>{if(objects.has(key))return null;const value={bytes,etag:crypto.randomUUID(),size:bytes.length};objects.set(key,value);return value;},get:async(key,options)=>{const o=objects.get(key);return o&&o.etag===options.onlyIf.etagMatches?{...o,body:new Response(o.bytes).body}:null;},delete:async keys=>{for(const k of keys)objects.delete(k);}}};
 const ids=[],cookies=[];
 for(let i=1;i<=5;i++){const s=subject(i);ids.push("email:"+s);cookies.push(emailCookie(await emailSession(env,{id:s,email_confirmed_at:"2026-01-01"},{enroll:true})).split(";")[0]);}
 const [founder,agent,other,member,unassigned]=ids;
 db.prepare("INSERT INTO staged_founder_roles(member_id) VALUES(?)").run(founder);
 for(const a of [agent,other]){
  db.prepare("UPDATE members SET status='active',adult_assurance_status='passed' WHERE id=?").run(a);
  db.prepare("INSERT INTO staged_agent_applications(member_id,display_name) VALUES(?,'Reviewer')").run(a);
  db.prepare("UPDATE staged_agent_applications SET state='approved',referral_code=?,decided_by=?,decided_at=datetime('now') WHERE member_id=?").run(crypto.randomUUID(),founder,a);
 }
 db.prepare("INSERT INTO referral_credit_members(member_id,agent_id) VALUES(?,?)").run(member,agent);
 const read=(i,mode,suffix="",e=env)=>onRequestGet({env:e,request:new Request(origin+"/api/profile-review?mode="+mode+suffix,{headers:i<0?{}:{cookie:cookies[i]}})});
 const write=(i,mode,body,from=origin,e=env)=>onRequestPost({env:e,request:new Request(origin+"/api/profile-review?mode="+mode,{method:"POST",headers:{origin:from,...(i<0?{}:{cookie:cookies[i]}),...(body instanceof FormData?{}:{"content-type":"application/json"})},body:body instanceof FormData?body:JSON.stringify(body)})});
 const grant=async a=>assert.equal((await write(0,"founder",{action:"grant",agentId:a,trained:true})).status,200);
 await grant(agent);await grant(other);
 const form=(a=agent,age=23,duplicate=false,requestId=crypto.randomUUID())=>{const d=new FormData();d.set("agentId",a);d.set("age",String(age));d.set("confirmed","true");d.set("consent","true");d.set("requestId",requestId);for(let i=0;i<3;i++)d.append("photo",new File([Uint8Array.from([255,216,255,duplicate?1:i,255,217])],"fixture.jpg",{type:"image/jpeg"}));return d;};
 return {db,env,ids,objects,read,write,form,grant};
}
test("consented three-photo review is limited to the assigned trained agent and cannot verify age or identity",async t=>{
 const {db,env,ids,objects,read,write,form}=await setup(t);const [,agent,other,member]=ids;
 assert.equal((await read(-1,"member")).status,401);
 assert.equal((await write(3,"member",form(agent,17))).status,400);
 assert.equal((await write(3,"member",form(other))).status,409);
 assert.equal((await write(3,"member",form(agent,23,true))).status,400);
 assert.equal((await write(3,"member",form(),"https://other.example")).status,403);
 assert.equal((await write(3,"member",form(),origin,{...env,PROFILE_MEDIA_SCANNER:undefined})).status,503);
 const requestId=crypto.randomUUID(),submission=await write(3,"member",form(agent,23,false,requestId));assert.equal(submission.status,200,await submission.clone().text());
 assert.equal((await submission.json()).review.state,"pending");assert.equal(objects.size,3);
 assert.equal((await write(3,"member",form(agent,23,false,requestId))).status,200);
 assert.equal((await (await read(2,"agent")).json()).items.length,0);
 assert.equal((await (await read(1,"agent")).json()).items[0].id,requestId);
 assert.equal((await read(2,"photo","&id="+requestId+"&slot=1")).status,404);
 assert.equal((await read(0,"photo","&id="+requestId+"&slot=1")).status,403);
 assert.equal((await read(1,"photo","&id="+requestId+"&slot=1")).status,200);
 assert.equal((await write(2,"agent",{id:requestId,action:"approved",reviewedAll:true,consistent:true})).status,409);
 assert.equal((await write(1,"agent",{id:requestId,action:"approved"})).status,400);
 assert.equal((await write(1,"agent",{id:requestId,action:"approved",reviewedAll:true,consistent:true})).status,409);
 for(const slot of [2,3])assert.equal((await read(1,"photo","&id="+requestId+"&slot="+slot)).status,200);
 assert.equal((await write(1,"agent",{id:requestId,action:"approved",reviewedAll:true,consistent:true})).status,200);
 assert.equal(objects.size,0);
 assert.equal((await read(1,"photo","&id="+requestId+"&slot=1")).status,404);
 assert.deepEqual({...db.prepare("SELECT status,identity_status,adult_assurance_status FROM members WHERE id=?").get(member)},{status:"pending",identity_status:"unverified",adult_assurance_status:"unverified"});
 assert.equal((await (await read(3,"member")).json()).review.state,"approved");
 assert.equal(db.prepare("SELECT count(*) AS n FROM agent_profile_review_audit WHERE review_id=? AND event='approved'").get(requestId).n,1);
 assert.equal((await write(3,"member",{id:requestId,action:"withdraw"})).status,200);
});
test("reviewer revocation, screening rejection, and withdrawal protect private photos",async t=>{
 const {env,ids,objects,read,write,form}=await setup(t);const [,agent]=ids;
 assert.equal((await write(3,"member",form(),origin,{...env,PROFILE_MEDIA_SCANNER:{fetch:async()=>new Response(null,{status:422})}})).status,422);
 assert.equal(objects.size,0);
 const id=crypto.randomUUID();assert.equal((await write(3,"member",form(agent,23,false,id))).status,200);
 assert.equal((await write(0,"founder",{action:"revoke",agentId:agent})).status,200);
 assert.equal((await read(1,"photo","&id="+id+"&slot=1")).status,403);
 assert.equal((await write(1,"agent",{id,action:"approved",reviewedAll:true,consistent:true})).status,403);
 assert.equal((await write(3,"member",{id,action:"withdraw"})).status,200);
 assert.equal(objects.size,0);
 const chosen=(await (await read(4,"member")).json()).agent.id;
 assert.equal(chosen,ids[2]);
 assert.equal((await write(4,"member",form(chosen))).status,200);
});
