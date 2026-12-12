import assert from "node:assert/strict";
import {mkdir} from "node:fs/promises";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
import {createOfflineOrigin} from "./fixtures/offline-origin.mjs";

const origin=process.env.EMORVA_QA_URL||"http://127.0.0.1:4187";
assert.match(origin,/^(?:http:\/\/(?:localhost|127\.0\.0\.1):\d+|https:\/\/[a-f0-9]{8}\.emorva\.pages\.dev)$/,"For local QA or an immutable Emorva Preview only.");
const externalRequest=url=>new URL(url).origin!==origin;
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
 ["/app",/welcome to emorva|welcome, qa fixture/i,"member"],
 ["/app/credits",/agent workspace/i,"agent"],
 ["/sign-in/email",/sign in with email/i,"email"],
 ["/sign-in/telegram",/emorva sign-in/i,"telegram-signin"],
 ["/app/desk",/available to connect/i,"connection-centre"],
 ["/operations",/emorva staff/i,"operations"],
 ["/founder",/founder workspace/i,"founder"],
];
let offlineOrigin;
try{
 for(const width of [320,375,390,768,1024,1440]){
  const context=await browser.newContext({viewport:{width,height:width<420?780:900},hasTouch:width<768,serviceWorkers:"block"});
  let emailSignedIn=true;
  let founderFunding=false,waiting=false;
  const page=await context.newPage();
  await context.route(externalRequest,route=>route.abort());
  await context.route(origin+"/api/**",r=>{
   const path=new URL(r.request().url()).pathname;
   const answer={
    "/api/telegram-web-signin":{enabled:false,signedIn:false},
    "/api/email-signin":{enabled:true,signedIn:emailSignedIn},
    "/api/me":maker,
    "/api/credits":{application:{name:"Fixture Community",state:"approved"},onboarding:{state:"ready",alias:"12345678"},currentAgent:{referralCode:"fixture",stock:0,directIssue:founderFunding},
     selected:null,agents:[],balance:0,requests:[],queue:waiting?[{id:"demo-request",units:500,state:"requested",receiptId:null}]:[],canTopUp:false,canFulfil:founderFunding},
    "/api/free-availability":{available:false,endsAt:null},
    "/api/founder-signin":{signedIn:true,provider:"telegram"},
    "/api/founder-workspace":{pendingCount:1,firstPending:{id:"qa",name:"Fictional agent with a longer label",state:"pending"},agents:[{id:"qa",name:"Fictional agent with a longer label",state:"pending",stock:0,referralCode:null,agentState:null}],founderId:"fictional-founder",canIssue:founderFunding,agencyEnabled:founderFunding,founderDirect:founderFunding},
   }[path];
   if(path==="/api/founder-workspace"){const q=new URL(r.request().url()).searchParams;if(q.has("pendingPage"))return r.fulfill({json:{pendingCount:1,page:0,applications:[{id:"qa",name:"Fictional agent with a longer label",state:"pending"}]}});if(q.has("application"))return r.fulfill({json:{application:{id:"qa",name:"Fictional agent with a longer label",state:"pending"}}});}
   return r.fulfill({status:answer?200:404,json:answer||{error:"No synthetic fixture."}});
  });
  for(const [path,heading,file] of pathChecks){
   emailSignedIn=path!=="/sign-in/email";
   await page.goto(origin+path,{waitUntil:"domcontentloaded"});
   await page.getByRole("heading",{name:heading}).first().waitFor();
   if(path==="/app"){
    const nav=page.getByRole("navigation",{name:"Member space"});
    if(width>=1024){
     const sidebar=await nav.boundingBox(), content=await page.locator("#member-content").boundingBox();
     assert.ok(sidebar.x+sidebar.width<=content.x,"The member sidebar must not cover content.");
    }
    const discover=nav.getByRole("button",{name:/discover/i});
    assert.ok((await discover.boundingBox()).height>=44,"Member navigation needs a 44px tap target");
    await discover.focus();
    assert.ok(await discover.evaluate(element=>element.matches(":focus-visible")),"Keyboard focus must be visible");
    await page.keyboard.press("Enter");
    await page.waitForFunction(()=>document.activeElement?.id==="member-content");
    assert.equal(await page.getByRole("button",{name:/find compatible people/i}).isEnabled(),false,"Unverified member must not search");
    await nav.getByRole("button",{name:/requests|introductions/i}).click();
    await page.getByRole("heading",{name:/requests|introductions/i}).first().waitFor();
    await nav.getByRole("button",{name:"Home",exact:true}).click();
    await page.getByRole("navigation",{name:"Your account tools"}).getByRole("button",{name:"Profile",exact:true}).click();
    await page.getByRole("heading",{name:/your profile/i}).waitFor();
   }
   if(path==="/sign-in/telegram")await page.getByText("Open a fresh sign-in link from the Emorva Mini App.",{exact:true}).waitFor();
   if(path==="/app/desk")await page.getByText("Open this screen through the official Emorva Telegram Mini App.",{exact:true}).waitFor();
   if(path==="/founder")await page.getByRole("heading",{name:"At a glance",exact:true}).waitFor();
   if(path==="/app/credits"){
    await page.getByRole("heading",{name:"Agent workspace"}).waitFor();
    assert.deepEqual((await page.locator("main h2").allTextContents()).slice(0,2),["Member top-ups","Personal spending balance"]);
   }
   if(["/app","/founder","/operations"].includes(path))assert.equal(await page.getByRole("link",{name:/emorva home|founder home/i}).locator("img").getAttribute("src"),"/assets/emorva-mark.png");
   await assertFits(page,path,width);
   if(output&&[390,1440].includes(width))await page.screenshot({path:join(output,file+"-"+width+".png"),fullPage:false});
  }
  if([390,1440].includes(width)){
   founderFunding=true;
   await page.goto(origin+"/founder");
   const priority=page.getByRole("region",{name:/Pending applications/});
   await priority.waitFor();
   const roleNav=page.getByRole("navigation",{name:"Founder quick navigation",exact:true});
   if(width===390){
    assert.equal(await page.getByRole("heading",{name:"Allocate credits",exact:true}).isVisible(),false);
    await roleNav.getByRole("link",{name:"Allocate",exact:true}).click();
    await page.getByRole("heading",{name:"Allocate credits",exact:true}).waitFor();
    assert.equal(await priority.isVisible(),false);
    await roleNav.getByRole("link",{name:"Team",exact:true}).click();
    await page.getByRole("region",{name:"Pending applications",exact:true}).waitFor();
    await roleNav.getByRole("link",{name:"Home",exact:true}).click();
    await page.getByRole("navigation",{name:"Founder tasks"}).getByRole("link",{name:"History",exact:true}).click();
    await page.getByRole("heading",{name:"Recent stock issuance",exact:true}).waitFor();
    assert.equal(await priority.isVisible(),false);
    await roleNav.getByRole("link",{name:"Home",exact:true}).click();
    await priority.waitFor();
    const dock=page.getByRole("navigation",{name:"Founder quick navigation",exact:true});
    assert.equal(await dock.getByRole("link").count(),4);
    assert.ok((await dock.getByRole("link",{name:"Fund",exact:true}).boundingBox()).height>=44);
   }
   if(width>=1024){
    const sidebar=await page.getByRole("navigation",{name:"Founder quick navigation",exact:true}).boundingBox(), content=await priority.boundingBox();
    assert.ok(sidebar.x+sidebar.width<=content.x,"The founder sidebar must not cover content.");
   }
   if(output)await page.screenshot({path:join(output,"founder-today-"+width+".png"),fullPage:false});
   await page.getByRole("navigation",{name:"Founder tasks"}).getByRole("link",{name:"Member top-ups",exact:true}).click();
   await page.getByRole("heading",{name:"Fund members",exact:true}).waitFor();
   assert.equal(new URL(page.url()).hash,"#agent-workspace");
   assert.deepEqual((await page.locator("main h2").allTextContents()).slice(0,2),["Fund members","Personal spending balance"]);
   await page.getByText("No stock top-up needed.",{exact:true}).waitFor();
   await page.getByText("No top-ups waiting.",{exact:true}).waitFor();
   await assertFits(page,"Founder wallet with no requests",width);
   waiting=true;
   await page.reload();
   await page.getByRole("heading",{name:"Assigned top-ups (1)",exact:true}).waitFor();
   assert.equal(await page.getByText("No top-ups waiting.",{exact:true}).count(),0);
   await page.getByRole("button",{name:"Review top-up",exact:true}).click();
   await page.getByRole("dialog",{name:"Confirm top-up"}).getByRole("button",{name:"Continue to confirmation"}).click();
   assert.equal(await page.getByRole("button",{name:"Confirm fulfilment",exact:true}).isEnabled(),false);
   await assertFits(page,"Founder wallet with pending top-up",width);
   if(output)await page.screenshot({path:join(output,"founder-fund-"+width+".png"),fullPage:false});
  }
  console.log(width+"px: home, member age gate and keyboard navigation, email and Telegram entry, connection centre, agent, founder and staff fit");
  await context.close();
 }
 offlineOrigin=await createOfflineOrigin();
 const offline=await browser.newContext({viewport:{width:390,height:780},hasTouch:true});
 const page=await offline.newPage();
 const sdk=[];
 await offline.route(url=>new URL(url).origin!==offlineOrigin.origin,r=>{if(r.request().url().includes("telegram-web-app.js"))sdk.push(r.request().url());return r.abort();});
 await page.goto(offlineOrigin.origin+"/app");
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
 assert.deepEqual(keys,["/app-offline/"]);
 const offlineAsset=await page.evaluate(async()=>{
   const response=await fetch("/app-offline/",{cache:"no-store",credentials:"omit",redirect:"error"});
   return {ok:response.ok,type:response.headers.get("content-type")};
 });
 assert.equal(offlineAsset.ok,true);
 assert.match(offlineAsset.type,/text\/html/);
 offlineOrigin.setOffline(true);
 await page.reload();
 await page.getByRole("heading",{name:"You’re offline",exact:true}).waitFor();
 await page.close();
 const reopened=await offline.newPage();
 await reopened.goto(offlineOrigin.origin+manifest.start_url);
 await reopened.getByRole("heading",{name:"You’re offline",exact:true}).waitFor();
 offlineOrigin.setOffline(false);
 await reopened.reload();
 await reopened.getByRole("heading",{name:/your space to connect|sign-in check incomplete/i}).waitFor();
 console.log("Standalone install, canonical offline asset, offline reopen, reconnect and private-cache isolation verified");
 await offline.close();

 const miniApp=await browser.newContext({
  viewport:{width:390,height:780},isMobile:true,hasTouch:true,
  userAgent:"Mozilla/5.0 (Linux; Android 14; Synthetic) AppleWebKit/537.36 Chrome/139.0 Mobile Safari/537.36",
 });
 const mini=await miniApp.newPage();
 const code="a".repeat(64),pin="1234abcd";
 const apiRequests=[];
 await miniApp.route(externalRequest,route=>{
  if(!route.request().url().includes("telegram-web-app.js"))return route.abort();
  return route.fulfill({contentType:"application/javascript",body:`window.Telegram={WebApp:{
    initData:"auth_date=1700000000&hash=synthetic",ready(){},expand(){},
    openLink(url){window.syntheticHandoff=url;}
  }};`});
 });
 await miniApp.route(origin+"/api/**",route=>{
  const request=route.request(),path=new URL(request.url()).pathname;
  apiRequests.push(path);
  if(path==="/api/telegram-web-signin"&&request.method()==="POST"){
   assert.equal(request.headers()["authorization"],"tma auth_date=1700000000&hash=synthetic");
   return route.fulfill({json:{code,pin}});
  }
  const answers={
   "/api/telegram-web-signin":{enabled:true,signedIn:false},
   "/api/email-signin":{enabled:false,signedIn:false},
   "/api/me":maker,
  };
  return route.fulfill({status:answers[path]?200:404,json:answers[path]||{error:"No fixture"}});
 });
 await mini.goto(origin+"/app/credits#tgWebAppData=synthetic&tgWebAppPlatform=android");
 await mini.getByRole("navigation",{name:"Your account tools"}).waitFor();
 assert.equal(await mini.getByText("Add Emorva to your home screen",{exact:true}).count(),0);
 assert.equal(await mini.getByRole("link",{name:"Credits and agents"}).count(),0);
 assert.ok(!apiRequests.includes("/api/credits"),"Telegram must not request the website credits surface");
 assert.equal(await mini.evaluate(()=>navigator.serviceWorker.controller),null);
 await mini.getByRole("button",{name:"Sign in on the website",exact:true}).click();
 await mini.getByText(pin,{exact:true}).waitFor();
 await mini.getByRole("link",{name:"Continue securely on the website"}).click();
 assert.equal(await mini.evaluate(()=>window.syntheticHandoff),origin+"/sign-in/telegram#"+code);
 await miniApp.close();
 console.log("Emulated Android Telegram WebView uses signed-init headers and the external-browser handoff without loading website credits or installing a service worker");
}finally{await browser.close();await offlineOrigin?.close();}
