import assert from "node:assert/strict";
import {mkdir} from "node:fs/promises";
import {pathToFileURL} from "node:url";
const origin=process.env.EMORVA_QA_URL||"http://127.0.0.1:4187";
assert.match(origin,/^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/);
const {chromium,webkit}=process.env.PLAYWRIGHT_ENTRY?await import(pathToFileURL(process.env.PLAYWRIGHT_ENTRY).href):await import("playwright");
const engine=process.env.EMORVA_QA_ENGINE||"chromium";
const browser=await (engine==="webkit"?webkit:chromium).launch(engine==="chromium"?{executablePath:process.env.CHROMIUM_PATH||"/usr/bin/chromium",args:["--no-sandbox"]}:{});
const out=process.env.EMORVA_QA_ARTIFACTS;if(out)await mkdir(out,{recursive:true});
try{
 for(const width of [320,375,390,768,1024,1440]){
  const pageHeight=width===320?540:844;
  const c=await browser.newContext({viewport:{width,height:pageHeight},hasTouch:width<768,serviceWorkers:"block",reducedMotion:"no-preference"});
  await c.route("https://**/*",r=>r.abort());
  let verified=false,available=false,requests=[],writes=0,releaseWrite,fail=false,checkNext=false,checks=0;
  let hold=new Promise(resolve=>{releaseWrite=resolve;});
  const wallet=()=>({application:null,currentAgent:null,selected:{id:"fixture-agent",name:"Fixture agent",active:1},agents:[],balance:0,requests,queue:[],canTopUp:true,canFulfil:false});
  await c.route(origin+"/api/**",async r=>{
   const path=new URL(r.request().url()).pathname,write=r.request().method()==="POST",ok=json=>r.fulfill({json});
   if(path==="/api/email-signin")return ok({enabled:true,signedIn:true,signupEnabled:true});
   if(path==="/api/telegram-web-signin")return ok({enabled:false,signedIn:false});
   if(path==="/api/me")return ok({id:"fixture-member",status:verified?"active":"pending",ageAssurance:verified?"passed":"unverified",profile:{public_name:"Fixture member",age_years:25,city:"Lagos",visibility:"discovery"},intents:["friendship"],wallets:[],telegramOnboarding:{linked:true}});
   if(path==="/api/age-declaration")return ok({recorded:true});
   if(path==="/api/age-assurance"){
    if(write)throw Error("Age status must be read only");
    if(!checkNext)return ok({enabled:true,mode:"manual",state:verified?"passed":"pending",id:"fixture-age"});
    checkNext=false;checks++;await hold;if(fail)return r.fulfill({status:503,json:{error:"Fixture unavailable"}});
    verified=true;return ok({mode:"manual",state:"passed"});
   }
   if(path==="/api/free-availability"){if(write){writes++;await hold;available=r.request().postDataJSON().action==="start";}return ok({available,endsAt:available?Math.floor(Date.now()/1000)+86400:null});}
   if(path==="/api/credits"){if(write){writes++;await hold;const data=r.request().postDataJSON();const item={id:data.requestId,units:data.units,state:"requested",receiptId:null};requests=[item];return ok({...wallet(),request:item});}return ok(wallet());}
   return r.fulfill({status:404,json:{error:"Fixture unavailable"}});
  });
  const p=await c.newPage();
  try{
   await p.goto(origin+"/app?view=profile&section=age");
   const card=p.getByRole("region",{name:"18+ age verification"});
   const check=card.getByRole("button",{name:"Refresh status",exact:true});
   await card.getByRole("heading",{name:"Awaiting review"}).waitFor();
   await p.waitForFunction(()=>document.querySelector(".age-verification-card")?.getAttribute("aria-busy")==="false");
   assert.equal(await check.isEnabled(),true);
   fail=true;checkNext=true;
   await check.click();await p.waitForFunction(()=>document.querySelector(".age-verification-card")?.getAttribute("aria-busy")==="true");
   assert.equal(await p.locator("dialog.experience-celebration").count(),0);
   releaseWrite();await card.getByText("Fixture unavailable",{exact:true}).waitFor();
   assert.equal(await p.locator("dialog.experience-celebration").count(),0);
   await p.waitForFunction(()=>document.querySelector(".age-verification-card")?.getAttribute("aria-busy")==="false");
   fail=false;checkNext=true;hold=new Promise(resolve=>{releaseWrite=resolve;});
   await check.click();await p.waitForFunction(()=>document.querySelector(".age-verification-card")?.getAttribute("aria-busy")==="true");
   assert.equal(await p.locator("dialog.experience-celebration").count(),0);
   releaseWrite();
   const result=p.getByRole("dialog",{name:"Age verification complete",exact:true});
   await result.waitFor();assert.equal(await result.evaluate(el=>el.matches(":modal")),true);
   assert.equal(await result.evaluate(el=>getComputedStyle(el).animationName),"completion-in");
   assert.equal(await result.evaluate(el=>getComputedStyle(el).opacity),"1","Dialog stays opaque throughout entrance");
   assert.equal(await result.evaluate(el=>getComputedStyle(el,"::backdrop").backgroundColor),"rgb(22, 12, 24)","Background remains visually isolated");
   const bounds=await result.boundingBox();assert.ok(bounds&&bounds.x>=0&&bounds.y>=0&&bounds.x+bounds.width<=width+1&&bounds.y+bounds.height<=pageHeight+1);
   assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   if(out&&width===390)await p.screenshot({path:out+"/"+engine+"-verification-completion.png",animations:"disabled"});
   await p.keyboard.press("Escape");
   await p.locator("dialog.app-completion").waitFor({state:"detached"});
   await p.reload();await p.getByRole("heading",{name:"Age verification complete",exact:true}).waitFor();
   assert.equal(await p.locator("dialog.app-completion").count(),0,"Already verified is status, not a new event");
   await p.goto(origin+"/app?view=profile&section=availability");
   const start=p.getByRole("button",{name:"I’m available",exact:true});await start.waitFor();hold=new Promise(resolve=>{releaseWrite=resolve;});
   await start.click();await p.getByRole("dialog",{name:"Working on your request…"}).waitFor();
   releaseWrite();const avail=p.getByRole("dialog",{name:"You’re available"});await avail.waitFor();
   await avail.getByRole("button",{name:"Done"}).click();await p.locator("dialog.app-completion").waitFor({state:"detached"});
   await p.goto(origin+"/app/credits#wallet-topup");
   await p.getByRole("spinbutton",{name:"Credit units"}).fill("1000");
   hold=new Promise(resolve=>{releaseWrite=resolve;});
   await p.getByRole("button",{name:"Request top-up",exact:true}).click();
   await p.getByRole("dialog",{name:"Submitting…"}).waitFor();assert.equal(await p.locator("dialog.experience-celebration").count(),0);
   releaseWrite();const topup=p.getByRole("dialog",{name:"Top-up requested.",exact:true});await topup.waitFor();
   assert.match(await topup.innerText(),/No credits have been added yet/);
   if(out&&width===390)await p.screenshot({path:out+"/"+engine+"-topup-completion.png",animations:"disabled"});
   await p.emulateMedia({reducedMotion:"reduce"});assert.equal(await topup.evaluate(el=>getComputedStyle(el).animationName),"none");
   await topup.getByRole("button",{name:"Done"}).click();
   await p.locator("dialog.app-completion").waitFor({state:"detached"});
   await p.getByRole("navigation",{name:"Wallet sections"}).getByRole("link",{name:"Agent",exact:true}).click();
   await p.getByRole("heading",{name:"Agent workspace",exact:true}).waitFor();
   assert.equal(await p.getByText("Top-up requested.",{exact:true}).count(),0);
   assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   assert.equal(writes,2);assert.equal(checks,2);
   console.log(engine+" "+width+"px: failure without success, verified age, separate pending and success layers, dismissal, no replay, availability, wallet, reduced motion, no stale banners");
  }finally{releaseWrite?.();await c.close();}
 }
}finally{await browser.close();}
