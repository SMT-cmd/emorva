import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
const origin=process.env.EMORVA_QA_URL||"http://127.0.0.1:4295";
assert.match(origin,/^http:\/\/(localhost|127\.0\.0\.1):\d+$/);
const {chromium}=process.env.PLAYWRIGHT_ENTRY?await import(pathToFileURL(process.env.PLAYWRIGHT_ENTRY).href):await import("playwright-core");
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||"/usr/bin/chromium",args:["--no-sandbox"]});
try{
 const context=await browser.newContext({viewport:{width:320,height:780},hasTouch:true,reducedMotion:"reduce",serviceWorkers:"block"});
 await context.addInitScript(()=>Object.defineProperty(navigator,"clipboard",{value:{writeText:async value=>{window.copied=value;}}}));
 await context.route("https://**/*",r=>r.abort());
 let member=false,fail=true,pending=false,approved=false,writes=0;
 const application=()=>({application:approved||pending?{name:"Fixture Community",state:approved?"approved":"pending"}:null,currentAgent:approved?{referralCode:"fixture-valid-agent-link",stock:100}:null});
 await context.route(origin+"/api/credits",r=>{
  if(!member)return r.fulfill({status:401,json:{error:"Sign in on the standalone website."}});
  if(r.request().method()==="POST"){
   writes++;
   assert.deepEqual(r.request().postDataJSON(),{action:"apply",name:"Fixture Community"});
   if(fail)return r.fulfill({status:503,json:{error:"Please try again."}});
   pending=true;
  }
  return r.fulfill({json:application()});
 });
 await context.route(origin+"/api/email-signin",r=>{
  if(r.request().method()==="POST"){member=true;return r.fulfill({json:{signedIn:true}});}
  return r.fulfill({json:{signedIn:member,enabled:true,signupEnabled:true}});
 });
 await context.route(origin+"/api/founder-signin",r=>r.fulfill({json:{signedIn:true,provider:"supabase"}}));
 await context.route(origin+"/api/founder-workspace",r=>r.fulfill({json:{canIssue:false,agencyEnabled:true,founderId:"fixture-owner",agents:[{id:"fixture-owner",name:"Fixture owner",state:"approved",agentState:"active",stock:0,referralCode:"founder-different-valid-link"}],issuance:[]}}));
 await context.route(origin+"/api/founder-operations",r=>r.fulfill({json:{items:[]}}));
 const page=await context.newPage();
 await page.goto(origin+"/agents/apply");
 await page.getByRole("link",{name:"Continue with email",exact:true}).click();
 await page.waitForURL(origin+"/sign-in/email?next=agent");
 await page.getByLabel("Email address",{exact:true}).fill("agent@example.invalid");
 await page.getByLabel("Password",{exact:true}).fill("fixture-only-no-account");
 await page.getByRole("button",{name:"Sign in with email",exact:true}).click();
 await page.waitForURL(origin+"/agents/apply");
 await page.getByLabel("Agent display name",{exact:true}).fill("Fixture Community");
 await page.getByRole("button",{name:"Submit application",exact:true}).click();
 await page.getByRole("alert").getByText("Please try again.").waitFor();
 assert.equal(await page.getByLabel("Agent display name",{exact:true}).inputValue(),"Fixture Community");
 fail=false;
 await page.getByRole("button",{name:"Submit application",exact:true}).click();
 await page.getByText("Application received",{exact:true}).waitFor();
 assert.equal(await page.getByRole("button",{name:"Copy referral link",exact:true}).count(),0);
 assert.equal(writes,2);
 approved=true;
 await page.reload();
 await page.getByRole("link",{name:"Open agent workspace"}).waitFor();
 for(const w of [320,375,390,768,1024,1440]){
  await page.setViewportSize({width:w,height:760});
  await page.getByRole("button",{name:"Copy referral link",exact:true}).click();
  assert.equal(await page.evaluate(()=>window.copied),"https://emorva.afrinethub.com.ng/app/credits?ref=fixture-valid-agent-link");
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,"Application clips at "+w);
 }
 await page.setViewportSize({width:320,height:760});
 await page.goto(origin+"/founder");
 await page.getByRole("button",{name:"Copy agent application link",exact:true}).click();
 assert.equal(await page.evaluate(()=>window.copied),"https://emorva.afrinethub.com.ng/agents/apply");
 await page.getByRole("button",{name:"Copy referral link",exact:true}).click();
 assert.equal(await page.evaluate(()=>window.copied),"https://emorva.afrinethub.com.ng/app/credits?ref=founder-different-valid-link");
 const allocation=page.getByRole("button",{name:"Allocate credits",exact:true});
 assert.equal(await allocation.isVisible(),true);
 assert.equal(await allocation.isEnabled(),false);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,"Founder clips at 320");
 console.log("Agent application sign-in, validation/retry, pending review, approved workspace, separate founder links and visible locked stock form verified.");
}finally{await browser.close();}
