import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";

const origin=process.env.EMORVA_QA_URL||"http://127.0.0.1:4292";
assert.match(origin,/^http:\/\/(localhost|127\.0\.0\.1):\d+$/,"Run this fixture locally, never on production.");
const {chromium}=process.env.PLAYWRIGHT_ENTRY?await import(pathToFileURL(process.env.PLAYWRIGHT_ENTRY).href):await import("playwright-core");
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||"/usr/bin/chromium",args:["--no-sandbox"]});
const ref="fixture-referral-to-verify";
const entry="/app/credits?ref="+ref;
try{
 const context=await browser.newContext({hasTouch:true,reducedMotion:"reduce",serviceWorkers:"block"});
 await context.addInitScript(()=>Object.defineProperty(navigator,"clipboard",{value:{writeText:async value=>{window.copied=value;}}}));
 await context.route("https://**/*",r=>r.abort());
 let signedIn=false,assigned=false,agent=false,posts=[];
 const model=()=>({selected:assigned?{id:"fixture-agent",active:1,name:"Fixture agent"}:null,application:agent?{name:"Fixture agent",state:"approved"}:null,currentAgent:agent?{referralCode:ref,stock:20}:null,agents:[],balance:0,requests:[],queue:[],canTopUp:false,canFulfil:false});
 await context.route(origin+"/api/credits*",r=>{
  if(!signedIn)return r.fulfill({status:401,json:{error:"Sign in on the standalone website."}});
  if(r.request().method()==="POST"){
   posts.push(r.request().postDataJSON());assigned=true;return r.fulfill({json:model()});
  }
  const token=new URL(r.request().url()).searchParams.get("ref");
  return r.fulfill({json:{...model(),referral:token===ref&&!assigned&&!agent?{name:"Fixture agent"}:null}});
 });
 await context.route(origin+"/api/email-signin",r=>{
  if(r.request().method()!=="GET"){signedIn=true;return r.fulfill({json:{signedIn:true}});}
  return r.fulfill({json:{signedIn,enabled:true,signupEnabled:true}});
 });
 const page=await context.newPage();
 await page.goto(origin+entry);
 await page.getByRole("link",{name:"Sign in to continue with this referral"}).click();
 await page.waitForURL(url=>url.pathname==="/sign-in/email"&&url.searchParams.get("ref")===ref);
 await page.getByRole("textbox",{name:"Email address"}).fill("test@example.invalid");
 await page.getByLabel("Password",{exact:true}).fill("not-a-real-password");
 await page.getByRole("button",{name:"Sign in with email",exact:true}).click();
 await page.waitForURL(origin+entry);
 await page.getByRole("button",{name:"Confirm referral"}).waitFor();
 assert.deepEqual(posts,[]);
 await page.getByRole("button",{name:"Confirm referral"}).click();
 await page.getByText("Your agent is Fixture agent.",{exact:true}).waitFor();
 assert.deepEqual(posts,[{action:"select",referralCode:ref}]);
 await page.reload();
 await page.getByText("Your agent is Fixture agent.",{exact:true}).waitFor();
 assert.equal(await page.getByRole("button",{name:"Confirm referral"}).count(),0);
 await page.goto(origin+"/sign-in/email?next=referral&ref=https%3A%2F%2Fexample.invalid");
 assert.equal(await page.getByRole("link",{name:"Continue to your account"}).getAttribute("href"),"/app");
 agent=true;assigned=false;
 await page.goto(origin+"/app/credits");
 const copy=page.getByRole("button",{name:"Copy referral link",exact:true});
 await copy.waitFor();
 for(const width of [320,375,390,768,1024,1440]){
  await page.setViewportSize({width,height:760});
  await copy.click();
  assert.equal(await page.evaluate(()=>window.copied),"https://emorva.afrinethub.com.ng"+entry);
  assert.ok((await copy.boundingBox()).height>=44);
  const show=page.getByRole("button",{name:"Show link",exact:true});
  await show.click();
  const link=page.getByRole("link",{name:"https://emorva.afrinethub.com.ng"+entry});
  await link.waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.getByRole("button",{name:"Hide link",exact:true}).click();
 }
 assert.equal(posts.length,1);
 await page.goto(origin+"/app/credits?ref=not-a-current-link");
 await page.getByText("This referral link is unavailable.",{exact:true}).waitFor();
 assert.equal(await page.getByRole("button",{name:"Confirm referral"}).count(),0);
 console.log("Referral preserved across sign-in, confirmed once, invalid link denied; copy and compact wallet passed at six widths.");
}finally{await browser.close();}
