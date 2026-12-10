import assert from "node:assert/strict";
import {mkdir} from "node:fs/promises";
import {join} from "node:path";
import {pathToFileURL} from "node:url";

const origin=process.env.EMORVA_QA_URL||"http://127.0.0.1:4187";
assert.match(origin,/^http:\/\/(?:localhost|127\.0\.0\.1):\d+$/,"For local synthetic QA only.");
const entry=process.env.PLAYWRIGHT_ENTRY;
const {chromium}=entry?await import(pathToFileURL(entry).href):await import("playwright-core");
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||"/usr/bin/chromium",args:["--no-sandbox"]});
const output=process.env.EMORVA_SCREENSHOTS;
if(output)await mkdir(output,{recursive:true});
const maker={
 id:"fixture-only",status:"pending",ageAssurance:"unverified",identityVerification:"unverified",
 profile:{public_name:"QA Fixture",age_years:31,city:"Lagos",visibility:"hidden"},intents:[],wallets:[],
};
const assertFits=async(page,path,width)=>{
 await page.evaluate(()=>document.fonts.ready);
 const scrollWidth=await page.evaluate(()=>document.documentElement.scrollWidth);
 assert.ok(scrollWidth<=width+1,path+" overflows at "+width+" px ("+scrollWidth+" px document)");
};
const pathChecks=[
 ["/",/chemistry/i,"home"],
 ["/app",/profile/i,"member"],
 ["/sign-in/email",/sign in with email/i,"email"],
 ["/founder",/founder workspace/i,"founder"],
];
try{
 for(const width of [320,375,390,768,1024,1440]){
  const context=await browser.newContext({viewport:{width,height:width<420?780:900},hasTouch:width<768});
  const page=await context.newPage();
  await context.route("https://**/*",route=>route.abort());
  await context.route(origin+"/api/**",r=>{
   const path=new URL(r.request().url()).pathname;
   const answer={
    "/api/telegram-web-signin":{enabled:false,signedIn:false},
    "/api/email-signin":{enabled:true,signedIn:true},
    "/api/me":maker,
    "/api/free-availability":{available:false,endsAt:null},
    "/api/founder-signin":{signedIn:true,provider:"telegram"},
    "/api/founder-workspace":{agents:[{id:"qa",name:"Fictional agent with a longer label",state:"pending",stock:0,referralCode:null,agentState:null}],founderId:"fictional-founder",canIssue:false},
   }[path];
   return r.fulfill({status:answer?200:404,json:answer||{error:"No synthetic fixture."}});
  });
  for(const [path,heading,file] of pathChecks){
   await page.goto(origin+path,{waitUntil:"domcontentloaded"});
   await page.getByRole("heading",{name:heading}).first().waitFor();
   if(path==="/app"){
    const nav=page.getByRole("navigation",{name:"Member space"});
    await nav.getByRole("button",{name:/discover/i}).click();
    assert.equal(await page.getByRole("button",{name:/find compatible people/i}).isEnabled(),false,"Unverified member must not search");
    await nav.getByRole("button",{name:/requests|introductions/i}).click();
    await page.getByRole("heading",{name:/requests|introductions/i}).first().waitFor();
    await nav.getByRole("button",{name:/profile/i}).click();
    await page.getByRole("heading",{name:/your profile/i}).waitFor();
   }
   if(path==="/founder")await page.getByText("Live credit issuance is off.",{exact:true}).waitFor();
   await assertFits(page,path,width);
   if(output&&[390,1440].includes(width))await page.screenshot({path:join(output,file+"-"+width+".png"),fullPage:false});
  }
  console.log(width+"px: home, member navigation and age gate, email and founder fit");
  await context.close();
 }
 const offline=await browser.newContext({viewport:{width:390,height:780},hasTouch:true});
 const page=await offline.newPage();
 const sdk=[];
 await offline.route("https://**/*",r=>{if(r.request().url().includes("telegram-web-app.js"))sdk.push(r.request().url());return r.abort();});
 await page.goto(origin+"/app");
 await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
 const guide=page.getByText("Add Emorva to your home screen",{exact:true});
 await guide.click();
 if(!(await page.getByRole("button",{name:"Install Emorva",exact:true}).isVisible())){
  await page.getByText("iPhone or iPad:",{exact:true}).waitFor();
 }
 assert.deepEqual(sdk,[],"Standalone mode should skip the Telegram SDK");
 const manifest=await page.evaluate(async()=>await (await fetch(document.querySelector('link[rel="manifest"]').href)).json());
 assert.equal(manifest.start_url,"/app");
 assert.equal(manifest.display,"standalone");
 const keys=await page.evaluate(async()=>{
  const result=[];
  for(const name of (await caches.keys()).filter(x=>x.startsWith("emorva-offline-"))){
   for(const request of await (await caches.open(name)).keys())result.push(new URL(request.url).pathname);
  }
  return result;
 });
 assert.deepEqual(keys,["/app-offline.html"]);
 await offline.setOffline(true);
 await page.reload();
 await page.getByRole("heading",{name:/offline|connection/i}).first().waitFor();
 console.log("Standalone install guide, manifest, no Telegram SDK, and private-cache isolation verified");
 await offline.close();
}finally{await browser.close();}
