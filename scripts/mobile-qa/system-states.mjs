// Run against a local production build only. All API responses are browser fixtures.
import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
const playwright=process.env.PLAYWRIGHT_ENTRY?pathToFileURL(process.env.PLAYWRIGHT_ENTRY):"playwright";
const {chromium}=await import(playwright);
const origin=new URL(process.env.QA_BASE_URL||"http://127.0.0.1:4292");
assert.ok(["127.0.0.1","localhost"].includes(origin.hostname),"Use a local fixture server");
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE,args:["--no-sandbox"]});
const widths=[320,375,390,768,1024,1440];
const cookie={name:"qa-member",value:"1",url:origin.origin};
async function context(width,options={}){
 const context=await browser.newContext({viewport:{width,height:820},reducedMotion:"reduce",serviceWorkers:"block",...options});
 await context.route("https://**/*",route=>route.abort());
 return context;
}
async function fit(page,width){
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
}
try{
 for(const width of widths){
  const c=await context(width);
  const page=await c.newPage();
  let unblock;
  const held=new Promise(resolve=>{unblock=resolve;});
  const script=async route=>{await held;await route.continue();};
  await page.route("**/assets/*.js",script);
  await c.route("**/api/**",r=>r.fulfill({json:{enabled:true,signedIn:false}}));
  await page.goto(origin.href,{waitUntil:"commit"});
  await page.getByRole("status").filter({hasText:"Opening Emorva"}).waitFor();
  await page.getByRole("link",{name:"Safety & help"}).waitFor();
  const logo=page.locator(".startup-hero-symbol");
  assert.equal(await logo.getAttribute("src"),"/assets/emorva-mark.png");
  await page.waitForFunction(()=>document.querySelector(".startup-hero-symbol").naturalWidth>0);
  assert.equal(await logo.evaluate(element=>getComputedStyle(element).animationName),"none");
  assert.equal(await page.locator(".startup-heart-outline path").evaluate(element=>getComputedStyle(element).animationName),"none");
  await fit(page,width);
  unblock();
  await page.getByRole("heading",{name:/where chemistry begins/i}).waitFor();
  assert.equal(await page.locator(".startup-launch").count(),0);
  await page.unroute("**/assets/*.js",script);
  await page.goto(new URL("/mistyped-link",origin).href);
  if(width<768){
   await page.getByRole("link",{name:"Back to app"}).waitFor();
   await fit(page,width);
  }else{
  const screen=page.getByRole("region",{name:"We couldn’t find this page."});
  await screen.waitFor();
  await fit(page,width);
  for(const cta of ["Back to home","Open member space"]){
   assert.ok((await screen.getByRole("link",{name:cta}).boundingBox()).height>=44);
  }

  }
  await c.addCookies([cookie]);
  const memberMissing=new URL("/app/mistyped-link",origin).href;
  await page.goto(memberMissing);
  await page.getByRole("link",{name:"Back to app"}).waitFor();
  assert.equal(await page.locator(".app-system-screen").count(),1);
  await page.waitForFunction(()=>document.activeElement?.id==="app-missing-title");
  await fit(page,width);
  await c.clearCookies();
  await page.goto(memberMissing);
  await page.getByRole("link",{name:"Back to app"}).waitFor();
  assert.equal(await page.locator(".app-system-screen").count(),1);
  await page.waitForFunction(()=>document.activeElement?.id==="app-missing-title");

  // Simulate a render failure in Discover, not a network write.
  await page.addInitScript(()=>{
   if(sessionStorage.getItem("qa-render-recovered"))return;
   const original=Array.prototype.find;
   const catalogIds=["social","dating","adult","activities","creators"];
   Array.prototype.find=function(predicate,thisArg){
    if(location.pathname==="/discover"&&this.length===catalogIds.length&&catalogIds.every((id,i)=>this[i]?.id===id))throw new Error("Fixture-only render error");
    return original.call(this,predicate,thisArg);
   };
  });
  await page.goto(new URL("/discover",origin).href);
  const error=page.getByRole("heading",{name:"We couldn’t open this page"});
  await error.waitFor();
  await page.waitForFunction(()=>document.activeElement?.textContent==="We couldn’t open this page");
  assert.equal(await page.getByText("Fixture-only render error").count(),0);
  await fit(page,width);
  await page.evaluate(()=>sessionStorage.setItem("qa-render-recovered","1"));
  await page.getByRole("button",{name:"Refresh page"}).click();
  await page.getByRole("heading",{name:width<768?/connection categories/i:/every connection has its own story/i}).waitFor();
  console.log(`${width}px: pre-mount, recovery, signed-in/out neutral 404; no page overflow`);
  await c.close();
 }

 const c=await context(375,{javaScriptEnabled:false});
 const page=await c.newPage();
 await page.goto(origin.href);
 await page.getByRole("heading",{name:"Turn on JavaScript"}).waitFor();
 assert.equal(await page.getByRole("status").filter({hasText:"Opening Emorva"}).isVisible(),false);
 await c.close();

 // Keep the actual app module and then the profile API held in separate phases.
 // The real mount, not the decorative animation, determines both transitions.
 const animatedContext=await context(390,{reducedMotion:"no-preference"});
 const animated=await animatedContext.newPage();
 await animatedContext.route("**/api/**",route=>{
  const path=new URL(route.request().url()).pathname;
  if(path==="/api/telegram-web-signin")return route.fulfill({json:{enabled:false,signedIn:false}});
  if(path==="/api/email-signin")return route.fulfill({json:{enabled:true,signedIn:true}});
  if(path==="/api/me")return accountHeld.then(()=>route.fulfill({json:{status:"active",ageAssurance:"passed",profile:null,intents:[],wallets:[]}}));
  return route.fulfill({status:404,json:{}});
 });
 let releaseModule,releaseAccount;
 const moduleHeld=new Promise(resolve=>{releaseModule=resolve;});
 const accountHeld=new Promise(resolve=>{releaseAccount=resolve;});
 await animated.route("**/assets/*.js",async route=>{await moduleHeld;await route.continue();});
 await animated.goto(new URL("/app",origin).href,{waitUntil:"commit"});
 const launcher=animated.locator(".startup-launch");
 await launcher.getByRole("status").filter({hasText:"Opening Emorva"}).waitFor();
 assert.deepEqual(await launcher.locator(".startup-hero-symbol").evaluate(element=>{
  const style=getComputedStyle(element);return [style.animationName,style.animationIterationCount];
 }),["emorva-launch-mark","1"]);
 assert.equal(await launcher.locator(".startup-heart-outline path").evaluate(element=>getComputedStyle(element).animationName),"emorva-heart-draw");
 await fit(animated,390);
 releaseModule();
 await animated.getByRole("status").filter({hasText:"Loading your account"}).waitFor();
 assert.equal(await launcher.count(),0);
 assert.ok(await animated.locator(".member-entry").isVisible());await fit(animated,390);
 releaseAccount();
 await animated.getByRole("heading",{name:"Welcome to Emorva"}).waitFor();
 assert.equal(await animated.getByRole("status").filter({hasText:"Loading your account"}).count(),0);
 await animatedContext.close();
 console.log("Bounded normal-motion launch, real signed-in boot, and mount without an artificial wait passed.");

 const mediaContext=await context(320);
 await mediaContext.addCookies([cookie]);
 let mediaMode="error",uploads=0,withdrawals=0;
 await mediaContext.route("**/api/**",async route=>{
  const request=route.request(),path=new URL(request.url()).pathname;
  if(path==="/api/email-signin")return route.fulfill({json:{enabled:true,signedIn:true}});
  if(path==="/api/telegram-web-signin")return route.fulfill({json:{enabled:false,signedIn:false}});
  if(path==="/api/me")return route.fulfill({json:{status:"active",ageAssurance:"passed",profile:null,intents:[],wallets:[]}});
  if(path==="/api/profile-media"){
   if(request.method()==="POST"){
    if(request.headers()["content-type"]?.includes("application/json")){
     assert.deepEqual(request.postDataJSON(),{action:"withdraw",mediaId:"fixture-media"});
     withdrawals++;mediaMode="withdrawn";
     return route.fulfill({json:{withdrawn:true}});
    }
    uploads++;
    mediaMode="uploaded";
    return route.fulfill({json:{ok:true,id:"fixture-media",status:"pending"}});
   }
   await new Promise(resolve=>setTimeout(resolve,300));
   if(mediaMode==="error")return route.fulfill({status:503,contentType:"text/html",body:"<p>fixture failure</p>"});
   return route.fulfill({json:{enabled:true,canUpload:true,canWithdraw:true,media:mediaMode==="uploaded"?[{id:"fixture-media",media_type:"photo",moderation_status:"pending",created_at:"2026-12-11 00:00:00",can_withdraw:1}]:[]}});
  }
  return route.fulfill({status:404,json:{}});
 });
 const member=await mediaContext.newPage();
 await member.goto(new URL("/app?view=profile&section=media",origin).href);
 const privateMedia=member.getByRole("region",{name:"Private profile media"});
 await privateMedia.getByRole("status").filter({hasText:"Loading private media"}).waitFor();
 await privateMedia.getByRole("alert").filter({hasText:"Private media is temporarily unavailable."}).waitFor();
 mediaMode="empty";
 await privateMedia.getByRole("button",{name:"Refresh media"}).click();
 await privateMedia.getByRole("status").filter({hasText:"No private media yet."}).waitFor();
 const file=privateMedia.getByLabel("Choose a photo or video");
 await file.setInputFiles({name:"empty.jpg",mimeType:"image/jpeg",buffer:Buffer.alloc(0)});
 await privateMedia.getByRole("alert").filter({hasText:"This file is empty."}).waitFor();
 assert.equal(await privateMedia.getByRole("button",{name:"Submit for review"}).isDisabled(),true);
 await file.setInputFiles({name:"fixture.png",mimeType:"image/png",buffer:Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jpHEAAAAASUVORK5CYII=","base64")});
 const image=privateMedia.getByRole("img",{name:"Selected photo preview"});
 await image.waitFor();
 await image.evaluate(node=>node.decode());
 assert.equal(uploads,0,"A preview must not upload the file");
 const sample=await file.evaluate(el=>({name:el.files[0].name,mimeType:el.files[0].type}));
 await privateMedia.getByRole("button",{name:"Remove file"}).click();
 assert.equal(await image.count(),0);
 assert.equal(await privateMedia.getByRole("button",{name:"Submit for review"}).isDisabled(),true);
 await file.setInputFiles({...sample,buffer:Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jpHEAAAAASUVORK5CYII=","base64")});
 await mediaContext.setOffline(true);
 await privateMedia.getByRole("status").filter({hasText:"You’re offline."}).waitFor();
 assert.equal(await privateMedia.getByRole("button",{name:"Submit for review"}).isDisabled(),true);
 await mediaContext.setOffline(false);
 await privateMedia.getByRole("button",{name:"Submit for review"}).click();
 await member.getByRole("dialog",{name:/File submitted for private review/}).getByRole("button",{name:"Done"}).click();
 await privateMedia.getByText(/Awaiting review/).waitFor();
 assert.equal(uploads,1);
 const withdraw=privateMedia.getByRole("button",{name:"Withdraw media",exact:true});
 await withdraw.click();
 await privateMedia.getByText("It does not erase retained copies.",{exact:false}).waitFor();
 await privateMedia.getByRole("button",{name:"Cancel",exact:true}).click();
 assert.equal(withdrawals,0);
 await withdraw.click();
 await privateMedia.getByRole("button",{name:"Confirm withdrawal",exact:true}).click();
 await member.getByRole("dialog",{name:/Media withdrawn/}).getByRole("button",{name:"Done"}).click();
 assert.equal(await withdraw.count(),0);
 assert.equal(withdrawals,1);
 await fit(member,320);
 console.log("No-JS startup and private media loading, failure/refresh, empty, validation, offline, single upload, and confirmed withdrawal passed.");
 await mediaContext.close();
}finally{await browser.close();}
