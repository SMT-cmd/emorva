import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
const origin=new URL(process.env.EMORVA_QA_URL||"http://127.0.0.1:4197");
assert.ok(origin.protocol==="http:"&&["127.0.0.1","localhost"].includes(origin.hostname));
const {chromium,webkit}=await import(process.env.PLAYWRIGHT_ENTRY?pathToFileURL(process.env.PLAYWRIGHT_ENTRY).href:"playwright-core");
const engine=process.env.EMORVA_QA_ENGINE||"chromium";
assert.ok(["chromium","webkit"].includes(engine));
const browser=engine==="webkit"?await webkit.launch():await chromium.launch({executablePath:process.env.CHROMIUM_PATH||"/usr/bin/chromium",args:["--no-sandbox"]});
try{
 for(const scenario of ["founder","member","wrong-provider","guest","stale","stale-focus"]){
  const context=await browser.newContext({viewport:{width:320,height:760},hasTouch:true,reducedMotion:"reduce",serviceWorkers:"block"});
  await context.route("https://**/*",r=>r.abort());
  let founderGets=0, writes=0, old;
  let factory=true, markFirstCheck;
  const firstCheck=new Promise(resolve=>{markFirstCheck=resolve;});
  await context.route("**/api/**",r=>{
   const request=r.request();
   const path=new URL(request.url()).pathname;
   const ok=json=>r.fulfill({json});
   if(request.method()!=="GET"){
    writes++;
    return r.fulfill({status:405,json:{}});
   }
   if(path==="/api/email-signin")return ok({enabled:true,signedIn:scenario!=="guest",signupEnabled:true});
   if(path==="/api/telegram-web-signin")return ok({enabled:false,signedIn:false});
   if(path==="/api/me")return ok({id:"fixture-member",status:"pending",ageAssurance:"unverified",
     founderCredits:{founder:true,unlimited:true},profile:{public_name:"Fixture name",age_years:25,city:"Lagos",visibility:"hidden"},intents:[],wallets:[]});
   if(path==="/api/founder-signin"){
    founderGets++;
    if(founderGets===1)markFirstCheck();
    if(scenario.startsWith("stale")&&founderGets===1){old=r;return;}
    return ok({signedIn:factory&&(scenario==="founder"||scenario==="wrong-provider"),
      provider:scenario==="wrong-provider"?"google":"supabase"});
   }
   return r.fulfill({status:404,json:{}});
  });
  const page=await context.newPage();
  const initialReply=["member","wrong-provider"].includes(scenario)?page.waitForResponse(r=>new URL(r.url()).pathname==="/api/founder-signin"):null;
  await page.goto(new URL("/app",origin).href);
  const link=page.getByRole("link",{name:"Founder tools",exact:true});
  const ageCheck=page.getByRole("heading",{name:"Finish your age check first",exact:true});
  if(scenario==="guest"){
   await page.getByRole("link",{name:"Sign in with email"}).waitFor();
   assert.equal(founderGets,0);
   assert.equal(await link.count(),0);
  }else{
   await ageCheck.waitFor();
   await firstCheck;
   if(scenario==="founder"){
    await link.waitFor();
    assert.equal(await link.getAttribute("href"),"/founder");
    assert.equal(new URL(page.url()).pathname,"/app","never auto-redirect a founder out of member mode");
    factory=false;
    const review=page.waitForResponse(r=>new URL(r.url()).pathname==="/api/founder-signin");
    await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
    await (await review).finished();
    await link.waitFor({state:"detached"});
   }else if(scenario.startsWith("stale")){
    await page.waitForFunction(()=>!!document.querySelector(".member-home-panel"));
    if(scenario==="stale")await page.evaluate(()=>{
     Object.defineProperty(document,"visibilityState",{configurable:true,value:"hidden"});
     document.dispatchEvent(new Event("visibilitychange"));
    });
    const review=page.waitForResponse(r=>new URL(r.url()).pathname==="/api/founder-signin");
    if(scenario==="stale")await page.evaluate(()=>{
     delete document.visibilityState;
     document.dispatchEvent(new Event("visibilitychange"));
    });
    else await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
    await (await review).finished();
    try{await old?.fulfill({json:{signedIn:true,provider:"supabase"}});}catch{}
    assert.ok(founderGets>=2);
    assert.equal(await link.count(),0);
   }else{
    await (await initialReply).finished();
    assert.ok(founderGets>=1);
    assert.equal(await link.count(),0);
   }
  }
  assert.equal(writes,0,"Founder discovery must not invoke login, logout, save or age writes");
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await context.close();
 }
 console.log("PASS "+engine+": 320px founder (age pending), normal member, wrong provider, guest and stale response");
}finally{await browser.close();}
