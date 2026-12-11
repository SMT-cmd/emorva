import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";

const origin=process.env.EMORVA_QA_URL||"http://127.0.0.1:4292";
assert.match(origin,/^http:\/\/(localhost|127\.0\.0\.1):\d+$/,"Run this fixture locally, never on production.");
const {chromium}=process.env.PLAYWRIGHT_ENTRY?await import(pathToFileURL(process.env.PLAYWRIGHT_ENTRY).href):await import("playwright-core");
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||"/usr/bin/chromium",args:["--no-sandbox"]});
const token="fixture-onboarding-link",short="/a/01234567",signup="/sign-in/email?join="+token;
const liveLink="https://emorva.afrinethub.com.ng"+short;
try{
 const context=await browser.newContext({hasTouch:true,reducedMotion:"reduce",serviceWorkers:"block"});
 await context.addInitScript(()=>Object.defineProperty(navigator,"clipboard",{value:{writeText:async value=>{window.copied=value;}}}));
 await context.route("https://**/*",r=>r.abort());
 let signedIn=false,assigned=false,agent=false,posts=[];
 const model=()=>({selected:assigned?{id:"fixture-agent",active:1,name:"Fixture agent"}:null,application:agent?{name:"Fixture agent",state:"approved"}:null,currentAgent:agent?{referralCode:token,stock:20}:null,onboarding:agent?{state:"ready",alias:"01234567"}:null,agents:[],balance:0,requests:[],queue:[],canTopUp:false,canFulfil:false});
 await context.route(origin+short,r=>r.fulfill({status:302,headers:{location:signup}}));
 await context.route(origin+"/api/credits",r=>{
  if(!signedIn)return r.fulfill({status:401,json:{error:"Sign in on the standalone website."}});
  assert.equal(r.request().method(),"GET","Credits must never request confirmation or change attribution.");
  return r.fulfill({json:model()});
 });
 await context.route(origin+"/api/agent-onboarding-link",r=>{
  assert.deepEqual(r.request().postDataJSON(),{code:token});
  return r.fulfill({json:{alias:short.split("/").at(-1)}});
 });
 await context.route(origin+"/api/telegram-web-signin",r=>r.fulfill({json:{enabled:true,signedIn:false}}));
 await context.route(origin+"/api/email-signin",r=>{
  if(r.request().method()==="GET")return r.fulfill({json:{signedIn,enabled:true,signupEnabled:true}});
  const body=r.request().postDataJSON();posts.push(body.action);
  assert.equal(body.onboardingCode,token);
  if(body.action==="signup")return r.fulfill({json:{checkEmail:true}});
  if(body.action==="confirm"){assigned=true;signedIn=true;return r.fulfill({json:{signedIn:true}});}
  throw new Error("Unexpected email action "+body.action);
 });
 const page=await context.newPage();
 await page.goto(origin+short);
 await page.waitForURL(origin+signup);
 await page.getByRole("heading",{name:"Create your account"}).waitFor();
 assert.equal(await page.getByRole("link",{name:"Continue with Telegram"}).getAttribute("href"),"https://t.me/EmorvaBot?start=join_"+token);
 await page.getByRole("textbox",{name:"Email address"}).fill("test@example.invalid");
 await page.getByRole("button",{name:"Continue",exact:true}).click();
 assert.deepEqual(posts,[]);
 await page.getByLabel("New password",{exact:true}).fill("not-a-real-password");
 await page.getByRole("button",{name:"Create an account",exact:true}).click();
 await page.getByLabel("Six-digit code",{exact:true}).fill("123456");
 await page.getByRole("button",{name:"Confirm email",exact:true}).click();
 await page.getByText("Your email is confirmed.",{exact:true}).waitFor();
 await page.getByRole("link",{name:"Continue to your account"}).click();
 await page.waitForURL(origin+"/app");
 await page.goto(origin+"/app/credits");
 await page.getByText("Your agent is Fixture agent.",{exact:true}).waitFor();
 assert.equal(await page.getByRole("button",{name:"Confirm referral"}).count(),0);
 assert.deepEqual(posts,["signup","confirm"]);
 await page.goto(origin+signup);
 assert.equal(await page.getByRole("link",{name:"Continue to your account"}).getAttribute("href"),"/app");
 assert.deepEqual(posts,["signup","confirm"],"Opening a link as an existing member does not mutate the account.");
 await page.goto(origin+"/sign-in/email?join=https%3A%2F%2Fexample.invalid");
 assert.equal(await page.getByRole("link",{name:"Continue to your account"}).getAttribute("href"),"/app");
 agent=true;assigned=false;
 await page.goto(origin+"/app/credits");
 await page.getByRole("navigation",{name:"Wallet sections"}).getByRole("link",{name:"Share",exact:true}).click();
 const copy=page.getByRole("button",{name:"Copy member onboarding link",exact:true});
 await copy.waitFor();
 for(const width of [320,375,390,768,1024,1440]){
  await page.setViewportSize({width,height:760});
  await copy.click();
  assert.equal(await page.evaluate(()=>window.copied),liveLink);
  assert.ok((await copy.boundingBox()).height>=44);
  const show=page.getByRole("button",{name:"Show link",exact:true});
  await show.click();
  await page.getByRole("link",{name:liveLink}).waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.getByRole("button",{name:"Hide link",exact:true}).click();
 }
 console.log("Short onboarding link, email confirmation with automatic assignment, Telegram attribution, non-mutating existing-account entry and link copying passed at six widths.");
}finally{await browser.close();}
