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
  const entry={slug:"fixture-crown",display_name:"Fixture entrant",photo_key:"fixture-photo",votes:0,ageReady:false,ageStage:"pending"};
  const writes=[];
  await c.route("https://**/*",r=>r.abort());
  await c.route(origin+"/api/**",async r=>{
   const url=new URL(r.request().url()),ok=json=>r.fulfill({json});
   if(url.pathname==="/api/credits")return ok({directConnections:true,application:{state:"approved",name:"Fixture agent"},currentAgent:{stock:0,directIssue:true},selected:null,agents:[],balance:0,requests:[],queue:[],canTopUp:false,canFulfil:false});
   if(url.pathname==="/api/agent-roster")return ok({verifiedSignupTotal:1,counts:{total:1,male:0,female:1,nonbinary:0,notShared:0},members:[{id:"fixture",label:"Fixture member",gender:"female"}],page:0,pageSize:20});
   if(url.pathname === "/api/founder-signin")return ok({signedIn:true,provider:"telegram"});
   if(url.pathname === "/api/founder-workspace")return ok({founderId:"fixture-owner",pendingCount:0,agents:[],issuance:[],canIssue:false,agencyEnabled:false});
   if(url.pathname === "/api/age-assurance")return ok({items:[],connected:true});
   if(url.pathname === "/api/crown" && url.searchParams.has("photo"))return r.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="100" height="130"><rect width="100%" height="100%" fill="#f8e0ce"/></svg>'});
   if(url.pathname === "/api/crown")return ok({round:"fixture",phase:"open",end:Date.now()+3600000,admin:url.searchParams.has("manage"),queue:[entry],entries:[],signedIn:true});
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
  await p.goto(origin+"/founder#founder-reviews");
  await p.getByText("Fixture agent recommends approval",{exact:true}).waitFor();
  await p.getByRole("button",{name:"Seen",exact:true}).click();
  await p.getByText("Fixture agent recommends approval · Seen",{exact:true}).waitFor();
  assert.equal(task.outcome,null);
  await p.getByRole("button",{name:"Decline matchmaking",exact:true}).click();
  await p.getByText("Founder · decline",{exact:true}).waitFor();
  assert.equal(task.outcome,"decline");assert.equal(writes.length,3);
  await p.goto(origin+"/founder");
  const crown=p.getByRole("link",{name:/Crown Review.*1 pending/});
  await crown.waitFor();await crown.click();
  await p.getByRole("heading",{name:"Crown Review · 1 pending"}).waitFor();
  await p.getByText("Age photos submitted · Open private age reviews").waitFor();
  assert.ok(await p.getByRole("button",{name:/approve/i}).first().isDisabled());
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  console.log(engine+" "+width+": scoped agent recommendation, inert Seen, Founder override, direct Crown queue.");
  }catch(e){console.error("Founder / agent QA snapshot",p.url(),await p.locator("body").innerText());throw e;}finally{await c.close();}
 }
}finally{await browser.close();}
