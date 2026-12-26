import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import {onRequestGet as readCredits,onRequestPost as postCredits} from "../functions/api/credits.js";
import {onRequestGet as readFounder,onRequestPost as postFounder} from "../functions/api/founder-workspace.js";
import {onRequestPost as checkout} from "../functions/api/website-checkout.js";
import {onRequestGet as receipt} from "../functions/api/connection-receipt.js";
import {getWebMember,issueHandoff,redeemHandoff,webCookie} from "../functions/_lib/telegram-web-session.js";
import {createWebsitePaidFlow} from "../functions/_lib/website-paid-flow.js";
import {websiteBalanceSql} from "../functions/_lib/web-credit-recovery.js";
import {boot,person,prepare} from "./helpers/website-fixture.js";

const url="https://preview.example.test";
const chargePath="/api/website-checkout";
const workspacePath="/api/credits";
const withSql=(raw,name)=>raw.exec(readFileSync(new URL("../database/staged/"+name+".sql",import.meta.url),"utf8"));
async function fixture(){
 const {raw,env:defaults}=boot();
 for(const name of ["telegram-web-session","profile-media-moderation","telegram-media-consent","member-blocking"])withSql(raw,name);
 const env={...defaults,
  TELEGRAM_WEB_SIGNIN_ENABLED:"true",TELEGRAM_BOT_TOKEN:"synthetic",
  WEBSITE_AGENT_WORKSPACE_ENABLED:"true",WEBSITE_AGENT_CREDIT_MUTATIONS_ENABLED:"true",
  WEBSITE_CHECKOUT_ENABLED:"true",WEBSITE_CREDIT_RECEIPTS_ENABLED:"true",MEMBER_BLOCKING_GUARDS_REQUIRED:"true",
  WEBSITE_CONNECTION_PRICES:'{"fwb":5000}',
 };
 // D1 executes atomic batches serially on this database. Serialize the local
 // adapter likewise so overlapping HTTP requests exercise the unique spend.
 const originalBatch=env.DB.batch.bind(env.DB);
 let last=Promise.resolve();
 env.DB.batch=statements=>{
  const next=last.then(()=>originalBatch(statements));
  last=next.catch(()=>{});
  return next;
 };
 const flow=createWebsitePaidFlow(env);
 await prepare(raw,flow);
 // Upgrade a database with existing role, referral, and issuance history.
 withSql(raw,"website-topups");
 withSql(raw,"website-topups");
 withSql(raw,"agent-contact-links");
 withSql(raw,"agent-contact-links");
 const cookies={};
 for(const [member,id] of Object.entries({ada:"10102",tunde:"10101",agent:"10103",outsider:"10104",founder:"10105"})){
  raw.prepare("UPDATE members SET telegram_user_id=? WHERE id=?").run(id,member);
  const {code,pin}=await issueHandoff(env,id);
  cookies[member]=webCookie(await redeemHandoff(env,code,pin)).split(";")[0];
  assert.equal((await getWebMember(new Request(url,{headers:{Cookie:cookies[member]}}),env)).id,member);
 }
 const call=(handler,path,member,body,{headers={},flags={}}={})=>handler({
  env:{...env,...flags},
  request:new Request(url+path,{
   method:body?"POST":"GET",
   headers:{...(body?{Origin:url,"Content-Type":"application/json"}:{}),...(member?{Cookie:cookies[member]}:{}),...headers},
   ...(body?{body:JSON.stringify(body)}:{})
  }),
 });
 return {raw,flow,call};
}

test("website credits upgrade keeps roles and verified manual agent choice, and fulfilment only spends the agent's lots",async()=>{
 const {raw,call}=await fixture();
 try{
  const get=(member,options)=>call(readCredits,workspacePath,member,null,options);
  const post=(member,body,options)=>call(postCredits,workspacePath,member,body,options);
  assert.equal((await get("ada",{flags:{WEBSITE_AGENT_WORKSPACE_ENABLED:""}})).status,404);
  assert.equal((await get("ada",{headers:{Authorization:"tma ignored"}})).status,401);
  assert.equal((await get()).status,401);
  assert.equal((await post("outsider",{action:"apply",name:"Other agent"},{headers:{Origin:"https://other.example.test"}})).status,403);
  const applied=await post("outsider",{action:"apply",name:"Other agent"});
  assert.equal((await applied.json()).application.state,"pending");
  assert.equal((await get("tunde").then(r=>r.json())).agents.length,1);
  const directory=(await get("tunde").then(r=>r.json())).agents[0];
  assert.deepEqual(directory,{id:"agent",name:"Test Community"});
  const referral=(await get("agent").then(r=>r.json())).currentAgent.referralCode;
  const linkPath=workspacePath+"?ref="+encodeURIComponent(referral);
  assert.equal((await call(readCredits,linkPath,null,null)).status,401);
  const preview=await call(readCredits,linkPath,"tunde",null).then(r=>r.json());
  assert.equal(preview.referral,undefined);
  assert.equal(preview.selected,null);
  assert.equal((await post("tunde",{action:"select",referralCode:referral})).status,400);
  assert.equal((await post("tunde",{action:"select",agentId:"agent"})).status,200);
  const afterReferral=await call(readCredits,linkPath,"tunde",null).then(r=>r.json());
  assert.equal(afterReferral.referral,undefined);
  assert.equal(afterReferral.selected.id,"agent");
  assert.equal((await post("tunde",{action:"select",agentId:"agent"})).status,200);
  assert.equal((await post("tunde",{action:"select",agentId:"outsider"})).status,409);
  raw.exec("INSERT INTO referral_credit_lots(id,agent_id,founder_id,receipt_reference,received_kobo,issued_units) VALUES('lot-extra','agent','founder','SECOND-LOT',100,1000)");
  const requestId=crypto.randomUUID(), request={action:"request",requestId,units:30500};
  assert.equal((await post("ada",request,{flags:{WEBSITE_AGENT_CREDIT_MUTATIONS_ENABLED:""}})).status,403);
  assert.equal((await post("ada",request)).status,200);
  assert.equal((await post("ada",request)).status,200);
  assert.equal((await post("ada",{...request,units:1})).status,409);
  assert.equal((await post("ada",{...request,requestId:crypto.randomUUID()})).status,409);
  assert.equal((await post("tunde",{action:"cancel",requestId})).status,409);
  const fulfil={action:"fulfil",requestId,reference:"SYNTHETIC-LABS",reviewed:true};
  assert.equal((await post("outsider",fulfil)).status,404);
  assert.equal((await post("agent",{...fulfil,reviewed:false})).status,400);
  const done=await Promise.all([post("agent",fulfil),post("agent",fulfil)]);
  assert.equal(done[0].status,200);
  assert.equal(done[1].status,200);
  const [first,replay]=await Promise.all(done.map(response=>response.json()));
  assert.equal(first.request.receiptId,replay.request.receiptId);
  assert.equal((await post("agent",{...fulfil,reference:"OTHER-REFERENCE"})).status,409);
  assert.equal((await post("ada",{action:"cancel",requestId})).status,409);
  assert.equal(raw.prepare(websiteBalanceSql).get("ada").balance,30500);
  assert.deepEqual(raw.prepare("SELECT units FROM referral_credit_allocations ORDER BY units DESC").all().map(row=>row.units),[30000,500]);
  const history=await get("ada").then(r=>r.json());
  assert.equal(history.balance,30500);
  assert.equal(history.requests[0].receiptId,first.request.receiptId);
  assert.deepEqual(history.queue,[]);
  const tooMuch={...request,requestId:crypto.randomUUID(),units:501};
  assert.equal((await post("tunde",tooMuch)).status,200);
  assert.equal((await post("agent",{...fulfil,requestId:tooMuch.requestId,reference:"SECOND-TOPUP"})).status,409);
  assert.equal(raw.prepare(websiteBalanceSql).get("tunde").balance,0);
  assert.equal((await post("tunde",{action:"cancel",requestId:tooMuch.requestId})).status,200);
  raw.exec("UPDATE members SET status='suspended' WHERE id='agent'");
  assert.equal((await get("ada").then(r=>r.json())).selected.active,0);
  assert.equal((await get("agent")).status,401);
 }finally{raw.close();}
});

test("agent contact settings are validated and reach only active assigned members",async()=>{
 const {raw,call}=await fixture();
 try{
  const get=(member,options)=>call(readCredits,workspacePath,member,null,options);
  const post=(member,body,options)=>call(postCredits,workspacePath,member,body,options);
  const save={action:"set_agent_contacts",whatsapp:"+234 801 234 5678",telegram:"@Example_Contact"};
  assert.equal((await post("ada",{...save,agentId:"agent"})).status,403);
  assert.equal((await post("agent",save,{headers:{Origin:"https://wrong.example.test"}})).status,403);
  assert.equal((await post("agent",{...save,whatsapp:"https://evil.example.test"})).status,400);
  assert.equal((await post("agent",{...save,telegram:"@../../login"})).status,400);
  assert.equal((await post("agent",save)).status,200);
  const mine=(await get("agent").then(r=>r.json())).currentAgent;
  assert.equal(mine.whatsapp,"+2348012345678");
  assert.equal(mine.telegram,"example_contact");
  const unassigned=await get("outsider").then(r=>r.json());
  assert.equal(unassigned.selected,null);
  assert.deepEqual(unassigned.agents,[{id:"agent",name:"Test Community"}]);
  const assigned=(await get("ada").then(r=>r.json())).selected;
  assert.equal(assigned.name,"Test Community");
  assert.deepEqual(Object.keys(assigned).sort(),["active","contacts","id","name"]);
  const wa=new URL(assigned.contacts.whatsapp);
  assert.equal(wa.origin,"https://wa.me");
  assert.equal(wa.pathname,"/2348012345678");
  assert.equal(wa.searchParams.get("text"),"Hi, I’d like to ask about Emorva credits.");
  assert.equal(assigned.contacts.telegram,"https://t.me/example_contact");
  assert.deepEqual((await get("ada",{flags:{WEBSITE_AGENT_CREDIT_MUTATIONS_ENABLED:"false"}}).then(r=>r.json())).selected.contacts,{whatsapp:null,telegram:null});
  assert.equal((await post("agent",{action:"set_agent_contacts",whatsapp:"",telegram:"@Example_Contact"})).status,200);
  assert.equal((await get("ada").then(r=>r.json())).selected.contacts.whatsapp,null);
  raw.exec("UPDATE members SET status='suspended' WHERE id='agent'");
  assert.deepEqual((await get("ada").then(r=>r.json())).selected.contacts,{whatsapp:null,telegram:null});
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM website_topup_requests").get().n,0);
 }finally{raw.close();}
});

test("agent applications may save private contact details without publishing or replacing them",async()=>{
 const {raw,call}=await fixture();
 try{
  const post=(body)=>call(postCredits,workspacePath,"outsider",body);
  assert.equal((await post({action:"apply",name:"New Agent",telegram:"@private_newagent"})).status,200);
  assert.equal(raw.prepare("SELECT telegram FROM website_agent_contact_channels WHERE member_id='outsider'").get().telegram,"private_newagent");
  assert.equal((await post({action:"apply",name:"New Agent",telegram:"@unwanted_change"})).status,200);
  assert.equal(raw.prepare("SELECT telegram FROM website_agent_contact_channels WHERE member_id='outsider'").get().telegram,"private_newagent");
  const directory=await call(readCredits,workspacePath,"tunde",null).then(r=>r.json());
  assert.deepEqual(directory.agents,[{id:"agent",name:"Test Community"}]);
  assert.equal((await post({action:"set_agent_contacts",telegram:"@still_pending"})).status,403);
 }finally{raw.close();}
});

test("website checkout requires explicit confirmation and authoritative receipt recovery after simultaneous submissions",async()=>{
 const {raw,flow,call}=await fixture();
 try{
  const connectionId=(await flow.request(person("ada"),{recipientId:"tunde",intent:"fwb"})).id;
  const post=(member,body,options)=>call(checkout,chargePath,member,{connectionId,...body},options);
  const quote={action:"quote"};
  assert.equal((await post("ada",quote,{flags:{WEBSITE_CHECKOUT_ENABLED:""}})).status,404);
  assert.equal((await post("ada",quote,{headers:{Authorization:"tma synthetic"}})).status,401);
  assert.equal((await post("ada",quote,{headers:{Origin:"https://third-party.example.test"}})).status,403);
  assert.equal((await post("ada",quote)).status,409);
  await flow.decide(person("tunde"),connectionId,"accept");
  assert.equal((await post("tunde",quote)).status,404);
  const first=await post("ada",quote).then(r=>r.json());
  assert.equal(first.shortfall,5000);
  const settle={action:"settle",quoteId:first.quoteId,confirmed:true};
  assert.equal((await post("ada",{...settle,confirmed:false})).status,400);
  assert.equal((await post("ada",settle)).status,402);
  raw.exec("INSERT INTO referral_credit_allocations(id,lot_id,agent_id,recipient_id,sale_reference,units) VALUES ('alloc','lot','agent','ada','TEST-CHARGE',6500)");
  raw.prepare("UPDATE staged_web_connection_quotes SET expires_at=datetime('now','-1 minute') WHERE id=?").run(first.quoteId);
  assert.equal((await post("ada",settle)).status,409);
  const fresh=await post("ada",quote).then(r=>r.json());
  const submissions=await Promise.all([
   post("ada",{...settle,quoteId:fresh.quoteId}),post("ada",{...settle,quoteId:fresh.quoteId})
  ]);
  assert.deepEqual(submissions.map(response=>response.status),[200,200]);
  const history=await call(receipt,"/api/connection-receipt?id="+connectionId,"ada").then(r=>r.json());
  const replay=await submissions[1].json();
  assert.deepEqual(history,{state:"charged",receipt:replay.receipt});
  assert.equal(raw.prepare("SELECT count(*) AS count FROM staged_web_connection_spends").get().count,1);
  assert.equal(raw.prepare(websiteBalanceSql).get("ada").balance,1500);
  await flow.contactConsent(person("ada"),connectionId,"+12025550104");
  assert.deepEqual(await flow.getContact(person("tunde"),connectionId),{contact:null});
 }finally{raw.close();}
});

test("founder agency route binds stock issuance and retries to the authorized owner",async()=>{
 const {raw,call}=await fixture();
 try{
  const path="/api/founder-workspace";
  const flags={FOUNDER_TELEGRAM_SIGNIN_ENABLED:"true",FOUNDER_TELEGRAM_USER_ID:"10105"};
  const invoke=(handler,member,body,next={})=>call(handler,path,member,body,{flags:{...flags,...next}});
  assert.equal((await invoke(readFounder,"agent")).status,401);
  assert.equal((await invoke(postFounder,"founder",{action:"enableFounderAgent",name:"Founder agent"})).status,200);
  const founderStock={action:"issue",agentId:"founder",reference:"PROMOTIONAL-1",units:800,receivedKobo:0};
  assert.equal((await invoke(postFounder,"founder",founderStock,{WEBSITE_AGENT_CREDIT_MUTATIONS_ENABLED:""})).status,403);
  assert.equal((await invoke(postFounder,"founder",{...founderStock,receivedKobo:100})).status,400);
  const [a,b]=await Promise.all([
   invoke(postFounder,"founder",founderStock),invoke(postFounder,"founder",founderStock)
  ]);
  assert.equal(a.status,200);
  assert.equal(b.status,200);
  assert.deepEqual(await a.json(),await b.json());
  assert.equal((await invoke(postFounder,"founder",{...founderStock,units:900})).status,409);
  const record=await invoke(readFounder,"founder").then(response=>response.json());
  assert.equal(record.agencyEnabled,true);
  assert.equal(record.issuance.filter(item=>item.reference==="PROMOTIONAL-1").length,1);
  assert.equal(record.agents.find(agent=>agent.id==="founder").stock,800);
 }finally{raw.close();}
});

test("founder-only stock gate enables audit-backed issuance without enabling member wallet mutations",async()=>{
 const {raw,call}=await fixture();
 try{
  const flags={FOUNDER_TELEGRAM_SIGNIN_ENABLED:"true",FOUNDER_TELEGRAM_USER_ID:"10105",WEBSITE_AGENT_CREDIT_MUTATIONS_ENABLED:"",WEBSITE_FOUNDER_STOCK_ENABLED:"true"};
  const path="/api/founder-workspace", invoke=(handler,member,body)=>call(handler,path,member,body,{flags});
  const issue={action:"issue",agentId:"agent",reference:"FOUNDER-ONLY-RECEIPT",units:300,receivedKobo:15000};
  assert.equal((await invoke(readFounder,"founder")).status,200);
  assert.equal((await invoke(readFounder,"founder").then(r=>r.json())).canIssue,true);
  assert.equal((await invoke(postFounder,"agent",issue)).status,401);
  assert.equal((await invoke(postFounder,"founder",{...issue,receivedKobo:0})).status,400);
  const [a,b]=await Promise.all([invoke(postFounder,"founder",issue),invoke(postFounder,"founder",issue)]);
  assert.equal(a.status,200);assert.equal(b.status,200);
  assert.deepEqual(await a.json(),await b.json());
  assert.equal((await invoke(postFounder,"founder",{...issue,units:301})).status,409);
  const row=raw.prepare("SELECT COUNT(*) AS n FROM referral_credit_lots WHERE receipt_reference=?").get(issue.reference);
  assert.equal(row.n,1);
  assert.equal((await call(readCredits,workspacePath,"agent",null,{flags}).then(r=>r.json())).canFulfil,false);
  assert.equal((await call(postCredits,workspacePath,"ada",{action:"request",requestId:crypto.randomUUID(),units:100},{flags})).status,403);
 }finally{raw.close();}
});

test("founder can search for an approved agent and allocate stock without prefunding, with one payment record",async()=>{
 const {raw,call}=await fixture();
 try{
  const flags={FOUNDER_TELEGRAM_SIGNIN_ENABLED:"true",FOUNDER_TELEGRAM_USER_ID:"10105"};
  const path="/api/founder-workspace";
  const opts={flags};
  const act=(member,body)=>call(postFounder,path,member,body,opts);
  const addMember=raw.prepare("INSERT INTO members(id,status) VALUES(?,'active')");
  const addApp=raw.prepare("INSERT INTO staged_agent_applications(member_id,display_name) VALUES(?,?)");
  const approve=raw.prepare("UPDATE staged_agent_applications SET state='approved',referral_code=?,decided_by='founder',decided_at=datetime('now') WHERE member_id=?");
  for(let i=0;i<103;i++){
   const target="fixture-agent-"+i;
   addMember.run(target);addApp.run(target,i===102?"Zulu Final Agent":"Alpha Fixture "+i);
   approve.run("short-test-agent-code-"+i,target);
  }
  assert.equal((await call(readFounder,path+"?agentSearch=Zulu","agent",null,opts)).status,401);
  const dashboard=await (await call(readFounder,path+"?agentSearch=final%20agent","founder",null,opts)).json();
  assert.deepEqual(dashboard.allocationAgents.map(x=>x.id),["fixture-agent-102"]);
  assert.equal(dashboard.agents.some(x=>x.id==="fixture-agent-102"),false);
  assert.equal(dashboard.issuedRateKobo,50);
  const data={action:"allocate",agentId:"fixture-agent-102",units:30000,requestId:crypto.randomUUID(),paymentRecorded:true};
  assert.equal((await act("agent",data)).status,401);
  assert.equal((await act("founder",{...data,paymentRecorded:false})).status,400);
  assert.equal((await act("founder",{...data,agentId:"founder"})).status,400);
  const [a,b]=await Promise.all([act("founder",data),act("founder",data)]);
  assert.deepEqual([a.status,b.status],[200,200]);
  const [left,right]=await Promise.all([a.json(),b.json()]);
  assert.deepEqual(left,right);
  const saved=raw.prepare("SELECT received_kobo,issued_units FROM referral_credit_lots WHERE agent_id=?").all(data.agentId);
  assert.deepEqual(saved.map(x=>[x.received_kobo,x.issued_units]),[[1500000,30000]]);
  assert.equal((await act("founder",{...data,units:31000})).status,409);
  assert.equal(raw.prepare("SELECT count(*) AS n FROM referral_credit_lots WHERE agent_id='founder'").get().n,0);
 }finally{raw.close();}
});

test("a founder acting as the assigned agent fulfils from zero stock without a self-top-up",async()=>{
 const {raw,call}=await fixture();
 try{
  const flags={FOUNDER_TELEGRAM_SIGNIN_ENABLED:"true",FOUNDER_TELEGRAM_USER_ID:"10105"};
  const opts={flags};
  assert.equal((await call(postFounder,"/api/founder-workspace","founder",{action:"enableFounderAgent",name:"Founder agent"},opts)).status,200);
  const post=(member,body)=>call(postCredits,workspacePath,member,body,opts);
  assert.equal((await post("outsider",{action:"select",agentId:"founder"})).status,200);
  const myCredits=await (await call(readCredits,workspacePath,"founder",null,opts)).json();
  assert.equal(myCredits.currentAgent.directIssue,true);
  assert.equal(myCredits.currentAgent.stock,0);
  const requestId=crypto.randomUUID();
  assert.equal((await post("outsider",{action:"request",requestId,units:2500})).status,200);
  const data={action:"fulfil",requestId,reference:"FOUNDER-TEST-RECEIVED",reviewed:true};
  assert.equal((await post("agent",data)).status,404);
  assert.equal((await post("founder",{...data,reviewed:false})).status,400);
  const [a,b]=await Promise.all([post("founder",data),post("founder",data)]);
  assert.deepEqual([a.status,b.status],[200,200]);
  assert.deepEqual(await a.json(),await b.json());
  assert.equal(raw.prepare(websiteBalanceSql).get("outsider").balance,2500);
  assert.equal(raw.prepare("SELECT sum(available) AS n FROM website_agent_lot_stock WHERE agent_id='founder'").get().n,0);
  const lots=()=>raw.prepare("SELECT issued_units,received_kobo FROM referral_credit_lots WHERE agent_id='founder'").all().map(x=>[x.issued_units,x.received_kobo]);
  assert.deepEqual(lots(),[[2500,0]]);
  const next=crypto.randomUUID();
  assert.equal((await post("outsider",{action:"request",requestId:next,units:1200})).status,200);
  assert.equal((await post("founder",{...data,requestId:next})).status,409);
  assert.deepEqual(lots(),[[2500,0]],"duplicate attestation must roll back the automatic issue");
  assert.equal(raw.prepare(websiteBalanceSql).get("outsider").balance,2500);
 }finally{raw.close();}
});

test("founder wallet entitlement, paginated funding hub and direct request navigation retain assignment controls",async()=>{
 const {raw,call}=await fixture();
 try{
  withSql(raw,"founder-personal-credits");
  const opts={flags:{FOUNDER_TELEGRAM_SIGNIN_ENABLED:"true",FOUNDER_TELEGRAM_USER_ID:"10105"}};
  const get=(member,path=workspacePath)=>call(readCredits,path,member,null,opts);
  const post=(member,body)=>call(postCredits,workspacePath,member,body,opts);
  const ownerPath="/api/founder-workspace";
  assert.equal((await call(postFounder,ownerPath,"founder",{action:"enableFounderAgent",name:"Founder"},opts)).status,200);
  const wallet=await get("founder").then(r=>r.json());
  assert.deepEqual(wallet.founderCredits,{founder:true,unlimited:true});assert.equal(wallet.canTopUp,false);assert.equal(wallet.balance,0);
  assert.equal((await post("founder",{action:"request",requestId:crypto.randomUUID(),units:100})).status,409);
  assert.deepEqual((await get("ada").then(r=>r.json())).founderCredits,{founder:false,unlimited:false});
  assert.equal((await post("outsider",{action:"select",agentId:"founder"})).status,200);
  const own=crypto.randomUUID(),other=crypto.randomUUID();
  assert.equal((await post("outsider",{action:"request",requestId:own,units:100})).status,200);
  assert.equal((await post("ada",{action:"request",requestId:other,units:200})).status,200);
  const dashboard=await call(readFounder,ownerPath,"founder",null,opts).then(r=>r.json());
  assert.deepEqual(dashboard.funding,{total:2,assigned:1});
  assert.equal((await call(readFounder,ownerPath+"?fundingPage=0","agent",null,opts)).status,401);
  const page=await call(readFounder,ownerPath+"?fundingPage=0","founder",null,opts).then(r=>r.json());
  assert.equal(page.total,2);assert.equal(page.requests.find(r=>r.id===own).assignedToFounder,1);assert.equal(page.requests.find(r=>r.id===other).assignedToFounder,0);
  assert.ok((await get("founder",workspacePath+"?request="+own).then(r=>r.json())).queue.some(r=>r.id===own));
  assert.ok(!(await get("founder",workspacePath+"?request="+other).then(r=>r.json())).queue.some(r=>r.id===other));
  assert.equal((await post("founder",{action:"fulfil",requestId:other,reference:"UNAUTH-ASSIGNMENT",reviewed:true})).status,404);
  assert.equal((await post("agent",{action:"fulfil",requestId:other,mode:"founder_issue",reviewed:true})).status,403);
  assert.equal((await post("founder",{action:"fulfil",requestId:other,mode:"founder_issue",reviewed:true})).status,404);
  const search=async(member,q)=>get(member,workspacePath+"?q="+encodeURIComponent(q)).then(r=>r.json());
  assert.equal((await search("agent",own)).queue.length,0);
  assert.equal((await search("founder",own.slice(0,8))).queue[0].id,own);
  const free={action:"fulfil",requestId:own,mode:"founder_issue",reviewed:true};
  const receipts=await Promise.all([post("founder",free),post("founder",free)]);
  assert.deepEqual(receipts.map(r=>r.status),[200,200]);
  const [a,b]=await Promise.all(receipts.map(r=>r.json()));
  assert.equal(a.request.receiptId,b.request.receiptId);
  assert.equal(raw.prepare(websiteBalanceSql).get("outsider").balance,100);
  const history=await call(readFounder,ownerPath+"?fundingPage=0&fundingStatus=all&fundingQuery="+a.request.receiptId,"founder",null,opts).then(r=>r.json());
  assert.equal(history.total,1);assert.equal(history.requests[0].state,"fulfilled");
  const pending=await call(readFounder,ownerPath+"?fundingPage=0&fundingQuery="+own,"founder",null,opts).then(r=>r.json());
  assert.equal(pending.total,0);
  assert.equal(raw.prepare(websiteBalanceSql).get("ada").balance,0);
 }finally{raw.close();}
});

test("a duplicate named application returns a recoverable conflict without saving contacts or changing referral ownership",async()=>{
 const {raw,call}=await fixture();
 try{
  withSql(raw,"agent-public-slugs");
  const flags={AGENT_PUBLIC_SLUG_SCHEMA:"ready",AGENT_PUBLIC_PAGES:"approved"};
  const post=(member,body)=>call(postCredits,workspacePath,member,body,{flags});
  const existing=await post("outsider",{action:"apply",name:"Test Community",telegram:"@private_fixture"});
  assert.equal(existing.status,409);
  assert.match((await existing.json()).error,/matchmaking name/i);
  assert.equal(raw.prepare("SELECT count(*) n FROM staged_agent_applications WHERE member_id='outsider'").get().n,0);
  assert.equal(raw.prepare("SELECT count(*) n FROM website_agent_contact_channels WHERE member_id='outsider'").get().n,0);
  assert.equal((await post("outsider",{action:"apply",name:"Crown"})).status,400);
  const fresh=await post("outsider",{action:"apply",name:"Fresh Connect",telegram:"@private_fixture"});
  assert.equal(fresh.status,200);
  assert.equal((await fresh.json()).application.name,"Fresh Connect");
  assert.equal((await post("tunde",{action:"apply",name:"FRESH CONNECT"})).status,409);
  assert.equal(raw.prepare("SELECT count(*) n FROM staged_agent_applications WHERE member_id='tunde'").get().n,0);
 }finally{raw.close();}
});
