import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
const origin=process.env.EMORVA_QA_URL||"http://127.0.0.1:4187";
assert.match(origin,/^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/);
const {chromium,webkit}=await import(pathToFileURL(process.env.PLAYWRIGHT_ENTRY).href);
const engine=process.env.EMORVA_QA_ENGINE||"chromium";
const browser=await (engine==="webkit"?webkit:chromium).launch(engine==="chromium"?{executablePath:process.env.CHROMIUM_PATH,args:["--no-sandbox"]}:{});
try{
 for(const width of [390,1366]){
  const c=await browser.newContext({viewport:{width,height:844},reducedMotion:"reduce",serviceWorkers:"block"});
  const task={id:"fixture-match",ref:"match:fixture",round:"match",kind:"age",name:"Fixture member",ready:1,outcome:null,byAgent:0,reviewer:"Founder",agentName:"Fixture agent",seen:null,flagged:null,recommendation:null,recommendationSeen:null};
  const entry={slug:"fixture-crown",display_name:"Fixture entrant",photo_key:"fixture-photo",votes:0,ageReady:false,ageStage:"pending",eligibility:"declared"};
  const conflict={slug:"fixture-conflict",display_name:"Fixture conflict",photo_key:"fixture-photo",votes:0,ageReady:false,ageStage:"passed",eligibility:"conflict"};
  const ready={slug:"fixture-ready",display_name:"Fixture ready",photo_key:"fixture-photo",votes:0,ageReady:true,ageStage:"passed",eligibility:"declared"};
  const writes=[];
  const agePending={id:"12345678-1234-1234-1234-123456789abc",name:"Age queue fixture",age:27,currentAge:27,submitted:Date.now()-60000,state:"pending"};
  const ageClosed={id:"bbbbbbbb-1234-1234-1234-123456789abc",name:"Verified fixture",age:26,currentAge:26,submitted:Date.now()-120000,decided:Date.now()-100000,state:"passed"};
  await c.route("https://**/*",r=>r.abort());
  await c.route(origin+"/api/**",async r=>{
   const url=new URL(r.request().url()),ok=json=>r.fulfill({json});
   if(url.pathname==="/api/credits")return ok({directConnections:true,application:{state:"approved",name:"Fixture agent"},currentAgent:{stock:0,directIssue:true},selected:null,agents:[],balance:0,requests:[],queue:[],canTopUp:false,canFulfil:false});
   if(url.pathname==="/api/agent-roster")return ok({verifiedSignupTotal:1,counts:{total:1,male:0,female:1,nonbinary:0,notShared:0},members:[{id:"fixture",label:"Fixture member",gender:"female"}],page:0,pageSize:20});
   if(url.pathname === "/api/founder-signin")return ok({signedIn:true,provider:"telegram"});
   if(url.pathname === "/api/founder-workspace")return ok({founderId:"fixture-owner",pendingCount:0,agents:[],issuance:[],canIssue:false,agencyEnabled:false});
   if(url.pathname === "/api/age-assurance"){
    assert.equal(r.request().method(),"GET","Notification route must not automatically fetch private evidence");
    const selected=[agePending,ageClosed].find(a=>a.id===url.searchParams.get("review"));
    return ok({items:[agePending],history:[ageClosed],pendingTotal:1,historyTotal:1,selected,connected:true});
   }
   if(url.pathname === "/api/crown" && url.searchParams.has("photo"))return r.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="100" height="130"><rect width="100%" height="100%" fill="#f8e0ce"/></svg>'});
   if(url.pathname === "/api/crown")return ok({round:"fixture",phase:"open",end:Date.now()+3600000,admin:url.searchParams.has("manage"),queue:[entry,conflict,ready],entries:[],signedIn:true});
   if(url.pathname === "/api/reviews"){
    const body=r.request().postDataJSON();
    if(body.action==="list")return ok({rows:[task],counts:{total:1,women:1,men:0},profiles:[]});
    writes.push(body);
    if(body.action==="recommend-approve"&&!body.owner){task.recommendation="approve";return ok({ok:true});}
    if(body.action==="seen"&&body.owner){task.recommendationSeen=1;return ok({ok:true});}
    if(body.action==="decline"&&body.owner){task.outcome="decline";return ok({ok:true});}
    assert.fail("Unexpected decision "+body.action);
   }
   return r.fulfill({status:404,json:{error:"Synthetic fixture unavailable"}});
  });
  const p=await c.newPage();
  try{
  await p.goto(origin+"/app/credits?from=agent#agent-members");
  await p.getByRole("heading",{name:"Member reviews"}).waitFor();
  assert.equal(await p.getByRole("button",{name:"Approve matchmaking",exact:true}).count(),0);
  await p.getByRole("button",{name:"Recommend approval",exact:true}).click();
  await p.getByText("Recommendation: Approve. Awaiting the Founder’s final decision.",{exact:true}).waitFor();
  assert.equal(task.outcome,null);assert.equal(writes.length,1);
  await p.goto(origin+"/founder#founder-reviews="+ageClosed.id);
  await p.getByText("Review from your notification",{exact:true}).waitFor();
  const notified=p.locator(".age-notified-review");
  await notified.getByText(/Verified fixture · 26/).waitFor();
  assert.equal(await notified.getByRole("button",{name:"View document & selfie"}).count(),0);
  await p.getByText(/Age queue fixture · 27/).waitFor();
  assert.equal(await p.getByRole("button",{name:"View document & selfie"}).count(),1);
  await p.evaluate(id=>{location.hash="founder-reviews="+id},agePending.id);
  await notified.getByText(/Age queue fixture · 27/).waitFor();
  assert.equal(await notified.getByRole("button",{name:"View document & selfie"}).count(),1);
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await p.getByText("Fixture agent recommends approval",{exact:true}).waitFor();
  await p.getByRole("button",{name:"Seen",exact:true}).click();
  await p.getByText("Fixture agent recommends approval · Seen",{exact:true}).waitFor();
  assert.equal(task.outcome,null);
  await p.getByRole("button",{name:"Decline matchmaking",exact:true}).click();
  await p.getByText("Founder · decline",{exact:true}).waitFor();
  assert.equal(task.outcome,"decline");assert.equal(writes.length,3);
  await p.goto(origin+"/founder");
  const crown=p.getByRole("link",{name:/Crown Review.*3 pending/});
  await crown.waitFor();await crown.click();
  await p.getByRole("heading",{name:"Crown Review · 3 pending"}).waitFor();
  const pendingRow=p.getByRole("article",{name:"Review Fixture entrant"});
  const conflictRow=p.getByRole("article",{name:"Review Fixture conflict"});
  const readyRow=p.getByRole("article",{name:"Review Fixture ready"});
  await pendingRow.getByText("Age photos received · awaiting review",{exact:true}).waitFor();
  await pendingRow.getByRole("link",{name:"Open private age review",exact:true}).waitFor();
  assert.equal(await pendingRow.getByRole("button",{name:"Approve and publish",exact:true}).count(),0);
  await pendingRow.getByText("Publication on hold",{exact:true}).waitFor();
  await conflictRow.getByText("Age verified",{exact:true}).waitFor();
  await conflictRow.getByText("Crown eligibility conflicts with account details",{exact:true}).waitFor();
  assert.equal(await conflictRow.getByRole("button",{name:"Approve and publish",exact:true}).count(),0);
  assert.equal(await readyRow.getByRole("button",{name:"Approve and publish",exact:true}).isEnabled(),true);
  const boxes=await p.locator("#review-entries .cr-review").evaluateAll(nodes=>nodes.map(n=>({top:n.getBoundingClientRect().top,bottom:n.getBoundingClientRect().bottom,width:n.getBoundingClientRect().width})));
  assert.equal(boxes.length,3);
  for(let i=1;i<boxes.length;i++)assert.ok(boxes[i].top>=boxes[i-1].bottom-1,"Crown review rows must not overlap");
  assert.ok(await p.locator(".cr-review-photo img").first().evaluate(n=>n.getBoundingClientRect().width<=90),"review portrait should be compact");
  entry.ageStage="passed";entry.ageReady=true;
  await p.reload();await pendingRow.getByText("Age verified",{exact:true}).waitFor();
  assert.equal(await pendingRow.getByRole("button",{name:"Approve and publish",exact:true}).isEnabled(),true);
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  console.log(engine+" "+width+": scoped agent recommendation, inert Seen, Founder override, direct Crown queue.");
  }catch(e){console.error("Founder / agent QA snapshot",p.url(),await p.locator("body").innerText());throw e;}finally{await c.close();}
 }
}finally{await browser.close();}
