import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
import {mkdir} from "node:fs/promises";
const origin=process.env.EMORVA_QA_URL||"http://127.0.0.1:4187";
assert.match(origin,/^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/);
const {chromium,webkit}=process.env.PLAYWRIGHT_ENTRY?await import(pathToFileURL(process.env.PLAYWRIGHT_ENTRY).href):await import("playwright");
const engine=process.env.EMORVA_QA_ENGINE||"chromium";
const browser=await (engine==="webkit"?webkit:chromium).launch(engine==="chromium"?{executablePath:process.env.CHROMIUM_PATH||"/usr/bin/chromium",args:["--no-sandbox"]}:{});
const output=process.env.EMORVA_QA_ARTIFACTS;
if(output)await mkdir(output,{recursive:true});
try{
 for(const width of [320,375,390,768]){
  const context=await browser.newContext({viewport:{width,height:width===320?568:844},hasTouch:true,reducedMotion:"reduce",serviceWorkers:"block",userAgent:"Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148"});
  let writes=0;
  await context.route("https://**/*",r=>r.abort());
  await context.route(origin+"/api/**",r=>{
   if(r.request().method()!=="GET"){writes++;return r.fulfill({status:400,json:{error:"Unexpected write"}});}
   if(r.request().url().endsWith("/api/email-signin"))return r.fulfill({json:{enabled:true,signedIn:false,signupEnabled:true}});
   if(r.request().url().endsWith("/api/telegram-web-signin"))return r.fulfill({json:{enabled:true,signedIn:false}});
   return r.fulfill({status:404,json:{error:"Synthetic fixture unavailable"}});
  });
  const p=await context.newPage();
  const appCheck=async(path)=>{
   await p.locator(".app-info-screen").waitFor();
   assert.equal(await p.locator(".public-header,.public-footer,.home-hero,.interior-intro,.creator-hero,.early-intro").count(),0,path);
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),path+" horizontal overflow at "+width);
   const nav=p.getByRole("navigation",{name:"App help and navigation"});
   assert.deepEqual(await nav.getByRole("link").allTextContents(),["Home","Safety","Privacy"]);
   assert.ok((await nav.getByRole("link",{name:"Home",exact:true}).boundingBox()).height>=44);
  };
  await p.goto(origin+"/app");
  await p.locator(".member-welcome").waitFor();
  assert.equal(await p.getByText("Your age is confirmed by a trusted provider, never by a tick box.",{exact:false}).count(),0);
  const brand=await p.locator(".member-entry-branding .member-brand").boundingBox(),age=await p.locator(".member-age-label").boundingBox();
  assert.ok(age.x>=brand.x+brand.width-1&&age.y<brand.y+brand.height&&age.y+age.height>brand.y,"18+ badge sits beside brand without overlap");
  const dock=p.getByRole("navigation",{name:"App help and navigation"});
  for(const [label,path] of [["Safety","/safety"],["Privacy","/privacy"]]){
   await dock.getByRole("link",{name:label,exact:true}).click();
   await p.waitForURL(origin+path);await appCheck(path);
   assert.equal(await dock.getByRole("link",{name:label,exact:true}).getAttribute("aria-current"),"page");
  }
  await dock.getByRole("button",{name:"Menu"}).click();
  await p.getByRole("dialog",{name:"Dashboard menu"}).getByText("Information",{exact:true}).click();
  await p.getByRole("dialog",{name:"Dashboard menu"}).getByRole("link",{name:"Terms",exact:true}).click();
  await p.waitForURL(origin+"/terms");await appCheck("/terms");
  for(const path of ["/how-it-works","/about","/creators","/early-access","/discover"]){
   await p.getByRole("button",{name:"More",exact:true}).click();
   await p.locator("#app-info-menu").locator('a[href="'+path+'"]').click();
   await p.waitForURL(origin+path);await appCheck(path);
  }
  await p.goto(origin+"/discover?group=adult");await appCheck("/discover adult");
  const ageInput=p.getByRole("textbox",{name:"Age (in years)"}),confirm=p.getByRole("checkbox",{name:"I confirm I’m 18 or older."}),submit=p.getByRole("button",{name:"Continue browsing"});
  await ageInput.waitFor();assert.equal(await p.getByRole("navigation",{name:"Connection options"}).count(),0);
  assert.match(await p.locator("#adult-browsing-scope").innerText(),/does not verify your age or enable member search, matching, payments or media sharing/);
  for(const control of [ageInput,p.locator(".adult-browsing-confirmation"),submit]){const box=await control.boundingBox();assert.ok(box&&box.height>=44&&box.width>=44);}
  for(const invalid of ["","17","100","18.5","1e2","-18","18 years"]){
   await ageInput.fill(invalid);await submit.click();await p.getByRole("alert").filter({hasText:"Enter an age from 18 to 99"}).waitFor();
   assert.equal(await p.getByRole("navigation",{name:"Connection options"}).count(),0);
   assert.equal(await ageInput.evaluate(el=>el===document.activeElement),true);
  }
  await ageInput.fill("18");await submit.click();await p.getByRole("alert").filter({hasText:"Check the box"}).waitFor();
  assert.equal(await confirm.evaluate(el=>el===document.activeElement),true);
  await confirm.check();await submit.click();
  const option=p.getByRole("navigation",{name:"Connection options"}).getByRole("link").first();await option.waitFor();
  assert.deepEqual(await p.evaluate(()=>Object.entries(sessionStorage).filter(([key])=>key.includes("adult"))),[["emorva-adult-browsing","yes"]]);
  assert.deepEqual(await p.evaluate(()=>Object.entries(localStorage).filter(([key])=>key.includes("adult"))),[]);
  await p.reload();await option.waitFor();assert.equal(await ageInput.count(),0);
  await option.click();await p.getByRole("link",{name:"Open Discover",exact:true}).waitFor();await appCheck("adult details");
  await p.getByRole("link",{name:/Back to /}).click();
  await p.getByRole("navigation",{name:"Connection options"}).waitFor();
  await p.goto(origin+"/privacy#age-check-privacy");await p.getByRole("heading",{name:"Media and verification",exact:true}).waitFor();
  assert.match(await p.locator(".app-info-topic").innerText(),/ID photo and selfie privately/);
  assert.match(await p.locator(".app-info-topic").innerText(),/7 days/);
  await p.getByRole("link",{name:"Back to Privacy"}).click();
  await p.getByRole("navigation",{name:"Privacy topics"}).waitFor();
  await p.getByRole("link",{name:"Financial and contact data",exact:true}).click();
  await p.getByRole("heading",{name:"Financial and contact data",exact:true}).waitFor();
  await p.goto(origin+"/terms#automated-use");await p.getByRole("heading",{name:"No scraping, mirroring or unauthorized reuse",exact:true}).waitFor();
  if(output&&width===390)await p.screenshot({path:output+"/"+engine+"-app-legal.png"});
  await dock.getByRole("link",{name:"Home",exact:true}).click();await p.locator(".member-welcome").waitFor();
  assert.equal(writes,0);
  await context.close();
  console.log(engine+" "+width+"px: brand spacing, every public mobile route, dock, menu, legal topics, adult catalogue gate and Home passed");
 }
 const context=await browser.newContext({viewport:{width:1440,height:900},hasTouch:false,serviceWorkers:"block"});
 await context.route("https://**/*",r=>r.abort());
 const p=await context.newPage();
 for(const width of [1024,1440]){await p.setViewportSize({width,height:900});for(const path of ["/website","/privacy","/terms","/safety","/discover","/how-it-works","/about","/creators","/early-access"]){
  await p.goto(origin+path);await p.locator(".public-footer").waitFor();assert.equal(await p.locator(".app-info-screen").count(),0);
 }}
 await context.close();
}finally{await browser.close();}
