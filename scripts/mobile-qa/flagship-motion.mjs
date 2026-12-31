// Real built application, synthetic read-only sign-in fixtures and one synthetic
// Founder approval. Never use a production origin. No mock app or paid action.
import assert from "node:assert/strict";
import {mkdir,writeFile} from "node:fs/promises";
import {pathToFileURL} from "node:url";
const origin=process.env.EMORVA_QA_URL||"http://127.0.0.1:4187";
assert.match(origin,/^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/);
const {chromium,webkit}=process.env.PLAYWRIGHT_ENTRY?await import(pathToFileURL(process.env.PLAYWRIGHT_ENTRY).href):await import("playwright");
const engine=process.env.EMORVA_QA_ENGINE||"chromium";
assert.ok(["chromium","webkit"].includes(engine));
const browser=await (engine==="webkit"?webkit:chromium).launch(engine==="chromium"?{executablePath:process.env.CHROMIUM_PATH||"/usr/bin/chromium",args:["--no-sandbox"]}:{});
const output=process.env.EMORVA_QA_ARTIFACTS;
if(output)await mkdir(output,{recursive:true});
const screenshot=async(page,name)=>{
 if(!output||process.env.EMORVA_MOTION_CAPTURE!=="1")return;
 // Animations have already been asserted above. Capture a stable frame
 // without changing the document's motion preference or waiting for loops.
 // Screenshots are evidence, not behavioral assertions; a renderer failure
 // must be reported explicitly and must not stop subsequent browser checks.
 try{await page.screenshot({path:`${output}/${engine}-${name}.png`,animations:"disabled",timeout:12000});}
 catch(error){console.warn(engine+" "+name+" screenshot unavailable: "+String(error));}
};
const animation=async(page,selector)=>page.locator(selector).first().evaluate(el=>getComputedStyle(el).animationName);
// A renderer failure must leave actionable route/DOM/console evidence.
function monitor(page,label){
 const events=[];let snapshot=null,stage="initial";
 const note=(type,value)=>events.push({stage,type,value});
 page.on("console",m=>note("console",{level:m.type(),text:m.text()}));
 page.on("pageerror",e=>note("pageerror",String(e)));
 page.on("crash",()=>note("crash",page.url()));
 page.on("requestfailed",r=>note("requestfailed",{url:r.url(),error:r.failure()?.errorText}));
 page.on("framenavigated",f=>{if(f===page.mainFrame())note("route",f.url());});
 const read=()=>page.evaluate(()=>({route:location.href,width:innerWidth,height:innerHeight,ready:document.readyState,dom:document.documentElement.outerHTML.slice(0,100000),heart:document.querySelector(".welcome-heart")?.outerHTML??null}));
 async function boundedRead(){let timer;try{return await Promise.race([read(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("DOM capture timed out")),5000);})]);}finally{clearTimeout(timer);}}
 return {async mark(name){stage=name;snapshot=await boundedRead();},async failed(error){
  let current=null,captureError=null;
  try{current=await boundedRead();}catch(e){captureError=String(e);}
  const data={engine,label,stage,route:page.url(),error:String(error),events,snapshot,current,captureError};
  console.error("MOTION_FAILURE "+JSON.stringify({...data,snapshot:snapshot&&{...snapshot,dom:undefined},current:current&&{...current,dom:undefined}}));
  if(output)await writeFile(output+"/"+engine+"-"+label+"-failure.json",JSON.stringify(data,null,2));
 }};
}
const welcomeSelectors=[".app-ambient>span",".app-ambient>i",".welcome-main"];
async function assertReduced(page,selectors){
 // Read all nodes in one document snapshot. A missing node is a failure, not
 // an animation that was silently skipped by the test.
 await page.waitForFunction(()=>matchMedia("(prefers-reduced-motion: reduce)").matches);
 const actual=await page.evaluate(selectors=>selectors.map(selector=>({
  selector,
  animations:Array.from(document.querySelectorAll(selector),node=>getComputedStyle(node).animationName),
 })),selectors);
 for(const item of actual){
  assert.ok(item.animations.length>0,"Missing reduced-motion element "+item.selector);
  assert.ok(item.animations.every(value=>value==="none"),item.selector+" must respect reduced motion: "+JSON.stringify(item.animations));
 }
}

try{
 for(const width of [320,375,390,768,1024,1440]){
  const c=await browser.newContext({viewport:{width,height:width===320?540:844},reducedMotion:"no-preference",serviceWorkers:"block",hasTouch:width<1024});
  await c.route("https://**/*",route=>route.abort());
  let release;
  const hold=new Promise(resolve=>{release=resolve;});
  await c.route(origin+"/api/**",async route=>{
   const path=new URL(route.request().url()).pathname;
   if(path==="/api/email-signin"){await hold;return route.fulfill({json:{enabled:true,signedIn:false,signupEnabled:true}});}
   if(path==="/api/telegram-web-signin")return route.fulfill({json:{enabled:true,signedIn:false}});
   return route.fulfill({status:404,json:{error:"Synthetic fixture unavailable"}});
  });
  const page=await c.newPage(),diagnostic=monitor(page,"normal-"+width);
  try{
   // Exercise the actual shared root on mobile, not just the already-correct /app.
   await page.goto(origin+(width<768?"/":"/app"),{waitUntil:"commit"});
   await page.waitForURL(origin+"/app");
   await page.locator(".app-boot-state").waitFor();
   assert.equal(await page.locator(".home-hero,.public-header,.public-footer").count(),0);
   assert.equal(await animation(page,".app-brand-opening .app-boot-heart path"),"opening-heart-draw");
   assert.equal(await page.locator(".app-boot-ring,.app-boot-logo").count(),0,"The old spinner does not render");
   assert.equal(await page.locator(".member-header,.app-access-dock,.member-welcome").count(),0,"Startup must be isolated");
   assert.equal(await animation(page,".app-boot-flare"),"boot-flame");
   assert.equal(await animation(page,".app-boot-art i"),"boot-cinder");
   assert.equal(await page.locator(".welcome-heart").count(),0);
   await diagnostic.mark("boot-complete");
   if(width===390)await screenshot(page,"boot");
   release();
   await page.locator(".member-welcome").waitFor();
   assert.equal(await page.locator(".app-boot-state").count(),0);
   const photo=page.locator(".welcome-photo>img");
   await photo.evaluate(img=>img.decode());
   assert.ok(await photo.evaluate(img=>img.naturalWidth>0));
   const image=await photo.boundingBox(),brand=await page.locator(".member-entry-branding").boundingBox();
   assert.ok(image&&brand&&brand.y>image.y+image.height-35,"Brand follows the photographic welcome");
   await diagnostic.mark("before-heart-evaluation");
   assert.equal(await page.locator(".welcome-heart").count(),0,"The intentionally simplified photographic welcome has no overlaid heart");
   assert.equal(await animation(page,".welcome-main"),"welcome-reveal");
   assert.equal(await animation(page,".app-ambient>span"),"velvet-drift");
   assert.equal(await animation(page,".app-ambient>i"),"velvet-ember");
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`Overflow at ${width}`);
   await page.getByRole("link",{name:"Sign in",exact:true}).focus();
   assert.ok(await page.getByRole("link",{name:"Sign in",exact:true}).evaluate(el=>el===document.activeElement));
   assert.equal(await page.getByRole("link",{name:"Create an account",exact:true}).count(),1);
   const dock=page.getByRole("navigation",{name:"App help and navigation"});
   assert.deepEqual(await dock.getByRole("link").allTextContents(),["Home","Safety","Privacy"]);
   await dock.getByRole("button",{name:"Menu"}).click();
   await page.getByRole("dialog",{name:"Dashboard menu"}).getByText("Information",{exact:true}).click();
   await page.getByRole("dialog",{name:"Dashboard menu"}).getByRole("link",{name:"Terms",exact:true}).waitFor();
   await page.getByRole("button",{name:"Close menu"}).click();
   if(width===390)await screenshot(page,"welcome");
   // Check live preference changes on the representative mobile viewport.
   // WebKit has intermittently lost the document during repeated media overrides
   // across contexts. Also exercise reduced motion from initial page load below.
   if(width===390){
    await page.emulateMedia({reducedMotion:"reduce"});
    await assertReduced(page,welcomeSelectors);
   }
   console.log(`${engine} ${width}px: held real request, release to welcome, independent motion, focus, no sideways overflow`);
  }catch(error){await diagnostic.failed(error);throw error;}finally{release();await c.close();}
 }
 // Check reduced motion on first paint at every supported width, with real
 // request-controlled startup and the same production welcome component.
 for(const width of [320,375,390,768,1024,1440]){
  const c=await browser.newContext({viewport:{width,height:width===320?540:844},reducedMotion:"reduce",serviceWorkers:"block",hasTouch:width<1024});
  let release;
  const hold=new Promise(resolve=>{release=resolve;});
  const p=await c.newPage(),diagnostic=monitor(p,"reduced-"+width);
  try{
   await c.route("https://**/*",route=>route.abort());
   await c.route(origin+"/api/**",async route=>{
    const path=new URL(route.request().url()).pathname;
    if(path==="/api/email-signin"){await hold;return route.fulfill({json:{enabled:true,signedIn:false,signupEnabled:true}});}
    if(path==="/api/telegram-web-signin")return route.fulfill({json:{enabled:true,signedIn:false}});
    return route.fulfill({status:404,json:{error:"Synthetic fixture unavailable"}});
   });
   await p.goto(origin+"/app",{waitUntil:"commit"});
   await p.locator(".app-boot-state").waitFor();
   await assertReduced(p,[".app-brand-opening .app-boot-heart path",".app-boot-flare",".app-boot-art i",".app-ambient>span",".app-ambient>i"]);
   await diagnostic.mark("reduced-startup");release();
   await p.locator(".member-welcome").waitFor();
   await diagnostic.mark("reduced-welcome");
   await assertReduced(p,welcomeSelectors);
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   assert.equal(await p.locator(".app-boot-state").count(),0);
   console.log(engine+" "+width+"px: initial reduced-motion startup and welcome, all decoration static");
  }catch(error){await diagnostic.failed(error);throw error;}finally{release();await c.close();}
 }
 const c=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:"block",reducedMotion:"no-preference"});
 await c.route("https://**/*",route=>route.abort());
 let approved=false,writes=0,releaseWrite;
 const pending={id:"fixture-agent",name:"Synthetic agent",state:"pending"};
 const pendingWrite=new Promise(resolve=>{releaseWrite=resolve;});
 await c.route(origin+"/api/**",async route=>{
  const url=new URL(route.request().url());
  if(url.pathname==="/api/founder-signin")return route.fulfill({json:{signedIn:true,provider:"telegram"}});
  if(url.pathname==="/api/founder-workspace"){
   if(route.request().method()==="POST"){
    assert.deepEqual(route.request().postDataJSON(),{action:"approve",memberId:pending.id});writes++;
    await pendingWrite;approved=true;return route.fulfill({json:{ok:true}});
   }
   if(url.searchParams.has("application"))return route.fulfill({json:{application:{...pending,state:approved?"approved":"pending",onboarding:approved?{state:"verification-required"}:null}}});
   if(url.searchParams.has("pendingPage"))return route.fulfill({json:{applications:approved?[]:[pending],pendingCount:approved?0:1,page:0}});
   return route.fulfill({json:{founderId:"fixture-owner",pendingCount:approved?0:1,firstPending:approved?null:pending,agents:[],issuance:[],canIssue:false,agencyEnabled:false}});
  }
  return route.fulfill({status:404,json:{error:"Synthetic fixture unavailable"}});
 });
 const page=await c.newPage();
 try{
  await page.goto(origin+"/founder#founder-today");
  await page.getByRole("link",{name:"Review next application"}).click();
  await page.getByRole("button",{name:"Approve",exact:true}).click();
  await page.getByRole("button",{name:"Confirm approval",exact:true}).click();
  await page.getByText("Recording your decision…",{exact:true}).waitFor();
  assert.equal(await page.locator(".experience-celebration").count(),0);
  releaseWrite();
  await page.getByRole("dialog",{name:"Application approved",exact:true}).waitFor();
  assert.equal(writes,1);
  assert.equal(await animation(page,".experience-celebration .experience-check-ring"),"confirmed-ring");
  assert.equal(await animation(page,".experience-celebration .experience-sparks"),"confirmed-sparks");
  await screenshot(page,"confirmed-application");
  await page.emulateMedia({reducedMotion:"reduce"});
  assert.equal(await animation(page,".experience-celebration .experience-check-ring"),"none");
  await page.getByRole("dialog",{name:"Application approved"}).getByRole("button",{name:"Done",exact:true}).click();
  await page.locator("dialog.app-completion").waitFor({state:"detached"});
  await page.getByRole("navigation",{name:"Admin quick navigation"}).getByRole("link",{name:"Home",exact:true}).click();
  await page.getByRole("link",{name:"Open applications"}).waitFor();
  assert.equal(writes,1);
  console.log(`${engine}: founder review only animates after confirmed server response; Home reachable with no additional write`);
 }finally{releaseWrite();await c.close();}
}finally{await browser.close();}
