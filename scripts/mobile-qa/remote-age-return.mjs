import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
const origin=new URL(process.env.QA_BASE_URL||"http://127.0.0.1:4381");
assert.ok(origin.protocol==="http:"&&["127.0.0.1","localhost"].includes(origin.hostname),"Use local fixtures only.");
const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY?pathToFileURL(process.env.PLAYWRIGHT_ENTRY).href:"playwright-core");
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE,args:["--no-sandbox"]});
const cleanReturn="/app?view=profile#age-verification",forgedReturn="/app?view=discover&age-check=return&status=passed&session=do-not-retain#age-verification";
try{
 for(const width of [320,375,390,768,1024,1440]){
  const c=await browser.newContext({viewport:{width,height:820},reducedMotion:"reduce",serviceWorkers:"block",hasTouch:width<768});
  await c.route("https://**/*",r=>r.abort());
  let state="pending",verified=false,fail=width===375,reads=0,writes=0,loads=0;
  await c.route("**/api/**",r=>{
   const req=r.request(),path=new URL(req.url()).pathname,ok=json=>r.fulfill({json});
   if(path==="/api/email-signin")return ok({enabled:true,signedIn:true});
   if(path==="/api/telegram-web-signin")return ok({enabled:false,signedIn:false});
   if(path==="/api/me"){loads++;return ok({id:"fixture-member",status:verified?"active":"pending",ageAssurance:verified?"passed":"unverified",profile:{public_name:"Fixture member",age_years:25,city:"Lagos"},intents:[],wallets:[]});}
   if(path==="/api/age-assurance"){if(req.method()!=="GET"){writes++;return r.fulfill({status:400,json:{error:"Unexpected write"}});}reads++;if(fail){fail=false;return r.fulfill({status:503,json:{error:"Fixture unavailable."}});}return ok({enabled:true,mode:"manual",state,id:state==="pending"?"fixture-review":undefined});}
   return r.fulfill({status:404,json:{}});
  });
  const p=await c.newPage();
  await p.goto(new URL(width===320?forgedReturn:"/app?view=profile&section=age",origin).href);
  if(width===320)await p.waitForURL(new URL(cleanReturn,origin).href);
  const card=p.getByRole("region",{name:"18+ age verification"});
  if(width===375){await card.getByRole("alert").waitFor();await card.getByRole("button",{name:"Refresh status"}).click();}
  await card.getByRole("heading",{name:"Awaiting review"}).waitFor();
  assert.equal(await p.getByRole("dialog",{name:"Age verification complete"}).count(),0);
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  if(width===390||width===768){
   state=width===390?"expired":"retry";
   await card.getByRole("button",{name:"Refresh status"}).click();
   await card.getByRole("heading",{name:width===390?"Send new photos":"Send clearer photos"}).waitFor();
   assert.equal(await card.getByRole("button",{name:"Submit for review"}).isEnabled(),false);
   assert.equal(await card.locator("input[type=file]").count(),2);
   state="pending";await p.reload();await card.getByRole("heading",{name:"Awaiting review"}).waitFor();
  }
  if(width===1440){
   state="passed";await card.getByRole("button",{name:"Refresh status"}).click();
   await card.getByText("Your account status hasn’t updated yet. Refresh status.",{exact:true}).waitFor();
   assert.equal(await p.getByRole("dialog",{name:"Age verification complete"}).count(),0);
  }
  const prior=loads;state="passed";verified=true;
  await card.getByRole("button",{name:"Refresh status"}).click();
  const complete=p.getByRole("dialog",{name:"Age verification complete",exact:true});await complete.waitFor();
  await p.keyboard.press("Escape");await complete.waitFor({state:"detached"});
  assert.ok(loads>prior);assert.equal(writes,0);assert.ok(reads>=2);
  assert.equal(contextPages(c),1);
  await c.close();console.log("PASS manual age decision return at "+width+"px: no spoof, no write before consent, private review, confirmed account status");
 }
 function contextPages(c){return c.pages().length}
 const t=await browser.newContext();
 await t.addInitScript(()=>{window.Telegram={WebApp:{initData:"fixture-telegram-init",ready(){},expand(){}}};});
 await t.route("https://**/*",r=>r.abort());
 let signedReads=0,writes=0;
 await t.route("**/api/**",r=>{
  const path=new URL(r.request().url()).pathname;
  if(path==="/api/me")return r.fulfill({json:{id:"fixture-telegram",status:"pending",ageAssurance:"unverified",profile:{age_years:25,public_name:"Fixture"},intents:[],wallets:[]}});
  if(path==="/api/age-assurance"){assert.equal(r.request().headers().authorization,"tma fixture-telegram-init");if(r.request().method()!=="GET")writes++;else signedReads++;return r.fulfill({json:{mode:"manual",state:"unverified"}});}
  return r.fulfill({status:404,json:{}});
 });
 const p=await t.newPage();await p.goto(new URL("/app?view=profile&section=age",origin).href);
 const region=p.getByRole("region",{name:"18+ age verification"});await region.getByRole("heading",{name:"Verify your age with two photos"}).waitFor();
 assert.ok(signedReads>0);assert.equal(writes,0);assert.equal(await region.getByRole("button",{name:"Submit for review"}).isEnabled(),false);
 await t.close();
}finally{await browser.close();}
