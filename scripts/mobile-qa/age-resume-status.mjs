import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
const origin=new URL(process.env.EMORVA_QA_URL||"http://127.0.0.1:4195");
assert.ok(origin.protocol==="http:"&&["127.0.0.1","localhost"].includes(origin.hostname));
const {chromium,webkit}=await import(process.env.PLAYWRIGHT_ENTRY?pathToFileURL(process.env.PLAYWRIGHT_ENTRY).href:"playwright-core");
const engine=process.env.EMORVA_QA_ENGINE||"chromium";
assert.ok(["chromium","webkit"].includes(engine));
const browser=engine==="webkit"?await webkit.launch():await chromium.launch({executablePath:process.env.CHROMIUM_PATH||"/usr/bin/chromium",args:["--no-sandbox"]});
try{
 for(const mismatched of [false,true]){
  const context=await browser.newContext({viewport:{width:390,height:800},hasTouch:true,reducedMotion:"reduce",serviceWorkers:"block"});
  await context.route("https://**/*",r=>r.abort());
  let fresh=false,providerReads=0,providerWrites=0,accountWrites=0,loads=0;
  await context.route("**/api/**",r=>{
   const request=r.request(),path=new URL(request.url()).pathname;
   const ok=json=>r.fulfill({json});
   if(path==="/api/email-signin")return ok({enabled:true,signedIn:true});
   if(path==="/api/telegram-web-signin")return ok({enabled:false,signedIn:false});
   if(path==="/api/me"){
    if(request.method()!=="GET"){accountWrites++;return r.fulfill({status:405,json:{}});}
    loads++;
    return ok({id:fresh&&mismatched?"another-account":"member-fixture",status:fresh?"active":"pending",ageAssurance:fresh?"passed":"unverified",
      profile:{public_name:fresh?"Server copy":"Original name",age_years:26,city:"Lagos",visibility:"hidden"},intents:[],wallets:[]});
   }
   if(path==="/api/age-assurance"){
    request.method()==="GET"?providerReads++:providerWrites++;
    return r.fulfill({status:503,json:{}});
   }
   if(path==="/api/free-availability")return ok({available:false,endsAt:null});
   return r.fulfill({status:404,json:{}});
  });
  const page=await context.newPage();
  await page.goto(new URL("/app?view=profile",origin).href);
  const name=page.getByLabel("Display name",{exact:true});
  await name.waitFor();
  await page.getByText("Age verification needed",{exact:true}).waitFor();
  await name.fill("Unsaved draft");
  const baseline=loads;
  fresh=true;
  const read=page.waitForResponse(r=>new URL(r.url()).pathname==="/api/me"&&r.request().method()==="GET");
  await page.evaluate(()=>{for(const event of ["focus","focus"])window.dispatchEvent(new Event(event));document.dispatchEvent(new Event("visibilitychange"));});
  await (await read).finished();
  if(mismatched){
   assert.equal(await page.getByText("Age verified",{exact:true}).count(),0);
   assert.equal(await page.getByText("Age verification needed",{exact:true}).count(),1);
  }else{
   await page.getByText("Age verified",{exact:true}).waitFor();
   await page.getByText("Your age check is complete. You choose whether your profile is discoverable.",{exact:true}).waitFor();
   assert.equal(await page.getByText("Your profile stays private until you verify your age and choose to be discoverable.",{exact:true}).count(),0);
  }
  assert.equal(await name.inputValue(),"Unsaved draft");
  assert.equal(loads,baseline+1,"foreground events coalesced");
  assert.deepEqual([providerReads,providerWrites,accountWrites],[0,0,0]);
  if(!mismatched){
   await page.goto(new URL("/app?view=profile&section=availability",origin).href);
   await page.getByText("Make your profile visible before turning on availability.",{exact:true}).waitFor();
   assert.equal(await page.getByText("Verify your age and make your profile visible before turning on availability.",{exact:true}).count(),0);
  }
  await context.close();
 }
 console.log("PASS "+engine+": account-only foreground status, identity isolation, intact draft, honest availability copy and no provider calls");
}finally{await browser.close();}
