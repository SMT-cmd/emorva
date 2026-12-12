import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
const origin=new URL(process.env.QA_BASE_URL||"http://127.0.0.1:4381");
assert.ok(origin.protocol==="http:"&&["127.0.0.1","localhost"].includes(origin.hostname),"Use local fixtures only.");
const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY?pathToFileURL(process.env.PLAYWRIGHT_ENTRY).href:"playwright-core");
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE,args:["--no-sandbox"]});
const provider="https://verification-partner.fixture.invalid/verify";
const cleanReturn="/app?view=profile#age-verification";
const forgedReturn="/app?view=discover&age-check=return&status=passed&session=do-not-retain#age-verification";
const widths=[320,375,390,768,1024,1440];
const at=path=>new URL(path,origin).href;
const text=(area,copy)=>area.getByText(copy,{exact:true});

try{
 for(const width of widths){
  const context=await browser.newContext({viewport:{width,height:820},reducedMotion:"reduce",serviceWorkers:"block",hasTouch:width<768});
  await context.route("https://**/*",r=>r.abort());
  let providerState=width===320?"pending":"unverified",checkResult="pending",verified=false,slowAccount=width===1440;
  let capacity=width===375,initialError=width===375,checkError=width===768,badLink=width===1024,starts=0,checks=0,loads=0;
  await context.route(provider,r=>r.fulfill({contentType:"text/html",body:'<!doctype html><h1>Verification partner fixture</h1><a href="'+at(forgedReturn)+'">Return to Emorva</a>'}));
  await context.route("**/api/**",r=>{
   const request=r.request(),path=new URL(request.url()).pathname;
   const ok=json=>r.fulfill({json});
   switch(path){
    case "/api/email-signin":return ok({enabled:true,signedIn:true});
    case "/api/telegram-web-signin":return ok({enabled:false,signedIn:false});
    case "/api/me":
     loads++;
     return ok({id:"fixture-member",status:verified&&!slowAccount?"active":"pending",ageAssurance:verified&&!slowAccount?"passed":"unverified",profile:{public_name:"Fixture member",age_years:25,city:"Lagos"},intents:[],wallets:[]});
    case "/api/age-declaration":return ok({recorded:true});
    case "/api/age-assurance":{
     if(request.method()==="GET"){
      if(initialError){initialError=false;return r.fulfill({status:503,json:{error:"Fixture unavailable."}});}
      return ok({enabled:true,state:providerState});
     }
     const {action}=request.postDataJSON();
     assert.ok(["begin","check"].includes(action));
     if(action==="begin"){
      starts++;
      if(capacity){capacity=false;return r.fulfill({status:429,json:{error:"Fixture free capacity reached."}});}
      providerState="pending";
      const url=badLink?"http://verification-partner.fixture.invalid/unsafe":provider;
      badLink=false;
      return ok({state:"pending",url});
     }
     checks++;
     if(checkError){checkError=false;return r.fulfill({status:503,json:{error:"Fixture temporary provider failure."}});}
     if(checkResult==="passed")verified=true;
     providerState=checkResult;
     return ok({state:checkResult});
    }
   }
   return r.fulfill({status:404,json:{}});
  });

  const page=await context.newPage();
  await page.goto(width===320?at(forgedReturn):at("/app?view=profile&section=age"));
  const card=page.getByRole("region",{name:"Age verification"});
  if(width===320){
   await page.waitForURL(at(cleanReturn));
   await text(card,"Age check in progress").waitFor();
   assert.equal(checks,1,"Return marker requests one server check");
   assert.equal(await page.getByRole("navigation",{name:"Member space"}).getByRole("button",{name:"Home",exact:true}).getAttribute("aria-current"),"page");
   assert.equal(verified,false);
   assert.equal(await page.getByText("Age verified",{exact:true}).count(),0);
   await page.getByRole("button",{name:"Discover",exact:true}).click();
   assert.equal(await page.getByRole("button",{name:"Find compatible people"}).count(),0);
   await page.getByRole("button",{name:"Go to profile",exact:true}).click();
  }
  if(width===375){
   await text(card,"Couldn’t confirm your age-check status. Try again when connected.").waitFor();
   await card.getByRole("button",{name:"Try loading again"}).click();
  }
  const begin=card.getByRole("button",{name:width===320?"Get verification link":"Start age verification",exact:true});
  await begin.waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.ok((await begin.boundingBox()).height>=44);
  await begin.focus();
  await begin.press("Enter");
  if(width===375){
   await text(card,"Free age checks are temporarily full").waitFor();
   assert.equal(await card.getByRole("link",{name:"Open verification provider"}).count(),0);
   await card.getByRole("button",{name:"Try age verification again"}).click();
   assert.equal(starts,2);
  }
  if(width===1024){
   await text(card,"The verification link couldn’t be opened. Get a new link or check your result.").waitFor();
   assert.equal(await card.getByRole("link",{name:"Open verification provider"}).count(),0);
   await card.getByRole("button",{name:"Get verification link"}).click();
  }
  const open=card.getByRole("link",{name:"Open verification provider"});
  await open.waitFor();
  assert.equal(await open.getAttribute("referrerpolicy"),"no-referrer");
  if(width===390){
   checkResult="expired";
   await card.getByRole("button",{name:"Check verification"}).click();
   await text(card,"This age check expired").waitFor();
   assert.equal(await open.count(),0);
   await card.getByRole("button",{name:"Try age verification again"}).click();
   await open.waitFor();
  }
  if(width===768){
   await card.getByRole("button",{name:"Check verification"}).click();
   await text(card,"Couldn’t confirm your age-check status. Try again when connected.").waitFor();
   assert.equal(verified,false);
  }
  assert.equal(await card.locator('input[type=file]').count(),0);
  await open.click();
  await page.getByRole("heading",{name:"Verification partner fixture"}).waitFor();
  checkResult="passed";
  const prior=loads;
  await page.getByRole("link",{name:"Return to Emorva"}).click();
  await page.waitForURL(at(cleanReturn));
  if(width===1440){
   await text(card,"Your account status hasn’t updated yet.").waitFor();
   assert.equal(await page.getByText("Age verified",{exact:true}).count(),0);
   slowAccount=false;
   await card.getByRole("button",{name:"Check verification"}).click();
  }
  const complete=page.getByRole("dialog",{name:"Age verification complete",exact:true});
  await complete.waitFor();
  await page.keyboard.press("Escape");
  await complete.waitFor({state:"detached"});
  await page.getByText("Age verified",{exact:true}).waitFor();
  assert.ok(loads>=prior+2,"Server re-read after return and successful check");
  await assert.doesNotReject(()=>page.waitForURL(at(cleanReturn)));
  assert.equal(await page.getByRole("navigation",{name:"Member space"}).getByRole("button",{name:"Home",exact:true}).getAttribute("aria-current"),"page");
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.equal(context.pages().length,1,"Same-tab provider launch and return");
  console.log("PASS remote age journey at "+width+"px");
  await context.close();
 }


 for(const width of [320,1280]){
  const alias=await browser.newContext({viewport:{width,height:800},serviceWorkers:"block",reducedMotion:"reduce"});
  let starts=0,checks=0;
  const canonical="https://canonical.emorva.fixture.invalid/app?view=profile#age-verification";
  await alias.route("https://**/*",r=>r.abort());
  await alias.route(url=>url.origin==="https://canonical.emorva.fixture.invalid"&&url.pathname==="/app"&&url.search==="?view=profile",r=>r.fulfill({contentType:"text/html",body:"<!doctype html><h1>Main Emorva sign-in fixture</h1>"}));
  await alias.route("**/api/**",r=>{
   const req=r.request(),path=new URL(req.url()).pathname;
   if(path==="/api/email-signin")return r.fulfill({json:{enabled:true,signedIn:true}});
   if(path==="/api/telegram-web-signin")return r.fulfill({json:{enabled:false,signedIn:false}});
   if(path==="/api/me")return r.fulfill({json:{id:"alias-member",status:"pending",ageAssurance:"unverified",profile:{public_name:"Alias fixture"},intents:[],wallets:[]}});
   if(path==="/api/age-declaration")return r.fulfill({json:{recorded:true}});
   if(path==="/api/age-assurance"){
    if(req.method()==="GET")return r.fulfill({json:{enabled:true,state:"pending",canonicalStartUrl:canonical}});
    if(req.postDataJSON().action==="begin")starts++;else checks++;
    return r.fulfill({json:{state:"pending"}});
   }
   return r.fulfill({status:404,json:{}});
  });
  const p=await alias.newPage();
  await p.goto(at("/app?view=profile&section=age"));
  const region=p.getByRole("region",{name:"Age verification"});
  const link=region.getByRole("link",{name:"Open Emorva to verify"});
  await link.waitFor();
  assert.equal(await link.getAttribute("href"),canonical);
  assert.equal(await region.getByRole("button",{name:"Get verification link"}).count(),0);
  await region.getByRole("button",{name:"Check verification"}).click();
  await region.getByRole("button",{name:"Check verification"}).waitFor();
  assert.equal(checks,1,"An existing signed-in attempt can still be checked");
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.ok((await link.boundingBox()).height>=44);
  await link.click();
  await p.getByRole("heading",{name:"Main Emorva sign-in fixture"}).waitFor();
  assert.equal(starts,0,"Leaving the alias does not create a provider attempt");
  await alias.close();
  console.log("PASS canonical start on alternate host at "+width+"px");
 }
 const telegram=await browser.newContext();
 await telegram.addInitScript(()=>{window.Telegram={WebApp:{initData:"fixture-telegram-init",ready(){},expand(){}}};});
 await telegram.route("https://**/*",r=>r.abort());
 let remoteCalls=0;
 await telegram.route("**/api/**",route=>{
  const path=new URL(route.request().url()).pathname;
  if(path==="/api/me")return route.fulfill({json:{id:"fixture-telegram",status:"pending",ageAssurance:"unverified",profile:null,intents:[],wallets:[]}});
  if(path==="/api/age-assurance")remoteCalls++;
  if(path==="/api/age-declaration"){assert.equal(route.request().headers().authorization,"tma fixture-telegram-init");return route.fulfill({json:{recorded:true}});}
  return route.fulfill({status:404,json:{}});
 });
 const t=await telegram.newPage();
 await t.goto(at("/app?view=profile&section=age"));
 await t.getByText("Declaration recorded",{exact:true}).waitFor();
 assert.equal(remoteCalls,0);
 assert.equal(await t.getByRole("region",{name:"Age verification",exact:true}).count(),0);
 await telegram.close();
 console.log("PASS Telegram continues to use signed declaration only");
}finally{await browser.close();}
