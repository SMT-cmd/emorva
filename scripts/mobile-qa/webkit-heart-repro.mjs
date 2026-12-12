// Real built application, synthetic read-only sign-in fixtures and one synthetic
// Founder approval. Never use a production origin. No mock app or paid action.
import assert from "node:assert/strict";
import {mkdir,writeFile} from "node:fs/promises";
import {pathToFileURL} from "node:url";
const origin=process.env.EMORVA_QA_URL||"http://127.0.0.1:4187";
assert.match(origin,/^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/);
const {chromium,webkit}=process.env.PLAYWRIGHT_ENTRY?await import(pathToFileURL(process.env.PLAYWRIGHT_ENTRY).href):await import("playwright");
const engine="webkit";
const mode=process.env.EMORVA_REPRO_MODE||"alone";
assert.ok(["alone","fifth"].includes(mode));
assert.ok(["chromium","webkit"].includes(engine));
const browser=await (engine==="webkit"?webkit:chromium).launch(engine==="chromium"?{executablePath:process.env.CHROMIUM_PATH||"/usr/bin/chromium",args:["--no-sandbox"]}:{});
const output=process.env.EMORVA_QA_ARTIFACTS;
if(output)await mkdir(output,{recursive:true});
const screenshot=async(page,name)=>{
 if(!output)return;
 // Animations have already been asserted above. Capture a stable frame
 // without changing the document's motion preference or waiting for loops.
 // Screenshots are evidence, not behavioral assertions; a renderer failure
 // must be reported explicitly and must not stop subsequent browser checks.
 try{await page.screenshot({path:`${output}/${engine}-${name}.png`,animations:"disabled",timeout:12000});}
 catch(error){console.warn(engine+" "+name+" screenshot unavailable: "+String(error));}
};
const animation=async(page,selector)=>page.locator(selector).first().evaluate(el=>getComputedStyle(el).animationName);
const welcomeSelectors=[".welcome-heart svg",".app-ambient>span",".app-ambient>i",".welcome-main"];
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
 for(const width of mode==="alone"?[1024]:[320,375,390,768,1024]){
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
  const page=await c.newPage();
  const events=[];
  let snapshot=null,stage="starting";
  const note=(type,data)=>events.push({time:Date.now(),stage,type,data});
  page.on("console",msg=>note("console",{level:msg.type(),text:msg.text()}));
  page.on("pageerror",error=>note("pageerror",String(error)));
  page.on("crash",()=>note("crash",page.url()));
  page.on("close",()=>note("close",page.url()));
  page.on("framenavigated",frame=>{if(frame===page.mainFrame())note("navigation",frame.url());});
  page.on("requestfailed",req=>note("requestfailed",{url:req.url(),failure:req.failure()?.errorText}));
  page.on("response",res=>{if(res.url().includes("/api/"))note("response",{url:res.url(),status:res.status()});});
  const capture=()=>page.evaluate(()=>({route:location.href,ready:document.readyState,visibility:document.visibilityState,width:innerWidth,height:innerHeight,body:document.body?.innerText,heart:document.querySelector(".welcome-heart")?.outerHTML??null,dom:document.documentElement.outerHTML.slice(0,100000)}));
  const bounded=(promise,ms)=>{let timer;return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("Diagnostic evaluation exceeded "+ms+"ms")),ms);})]).finally(()=>clearTimeout(timer));};
  try{
   // Exercise the actual shared root on mobile, not just the already-correct /app.
   await page.goto(origin+(width<768?"/":"/app"),{waitUntil:"commit"});
   await page.waitForURL(origin+"/app");
   await page.locator(".app-boot-state").waitFor();
   assert.equal(await page.locator(".home-hero,.public-header,.public-footer").count(),0);
   assert.equal(await animation(page,".app-boot-ring-progress"),"brand-ring-spin");
   assert.equal(await animation(page,".app-boot-logo"),"brand-mark-breathe");
   assert.equal(await page.locator(".member-header,.app-access-dock,.member-welcome").count(),0,"Startup must be isolated");
   assert.equal(await animation(page,".app-boot-flare"),"boot-flame");
   assert.equal(await animation(page,".app-boot-art i"),"boot-cinder");
   assert.equal(await page.locator(".welcome-heart").count(),0);
   if(width===390)await screenshot(page,"boot");
   release();
   await page.locator(".member-welcome").waitFor();
   assert.equal(await page.locator(".app-boot-state").count(),0);
   const photo=page.locator(".welcome-photo>img");
   await photo.evaluate(img=>img.decode());
   assert.ok(await photo.evaluate(img=>img.naturalWidth>0));
   const image=await photo.boundingBox(),brand=await page.locator(".member-entry-branding").boundingBox();
   assert.ok(image&&brand&&brand.y>image.y+image.height-35,"Brand follows the photographic welcome");
   stage="before-heart-evaluation";
   snapshot=await bounded(capture(),5000);
   note("before-evaluation",{route:snapshot.route,width:snapshot.width,height:snapshot.height,heart:snapshot.heart,visibility:snapshot.visibility});
   stage="heart-evaluation";
   // Same locator.evaluate as the failed run, not a DOM existence substitute.
   assert.equal(await animation(page,".welcome-heart svg"),"velvet-heartbeat");
   stage="after-heart-evaluation";
   assert.equal(await animation(page,".app-ambient>span"),"velvet-drift");
   assert.equal(await animation(page,".app-ambient>i"),"velvet-ember");
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`Overflow at ${width}`);
   await page.getByRole("link",{name:"Sign in with email",exact:true}).focus();
   assert.ok(await page.getByRole("link",{name:"Sign in with email",exact:true}).evaluate(el=>el===document.activeElement));
   assert.equal(await page.getByRole("link",{name:"Create an account",exact:true}).count(),1);
   assert.equal(await page.getByRole("navigation",{name:"App help and navigation"}).getByRole("link").count(),4);
   if(width===390)await screenshot(page,"welcome");
   // Check live preference changes on the representative mobile viewport.
   // WebKit has intermittently lost the document during repeated media overrides
   // across contexts. Also exercise reduced motion from initial page load below.
   if(width===390){
    await page.emulateMedia({reducedMotion:"reduce"});
    await assertReduced(page,welcomeSelectors);
   }
   console.log(`${engine} ${width}px: held real request, release to welcome, independent motion, focus, no sideways overflow`);
  }catch(error){
   const failure={mode,width,stage,url:page.url(),error:String(error),events,snapshot,atFailure:null};
   try{failure.atFailure=await bounded(capture(),5000);}catch(e){failure.captureError=String(e);}
   console.error("WEBKIT_REPRO_FAILURE "+JSON.stringify({...failure,snapshot:failure.snapshot&&{...failure.snapshot,dom:undefined},atFailure:failure.atFailure&&{...failure.atFailure,dom:undefined}}));
   if(output)await writeFile(output+"/webkit-repro-"+mode+"-"+width+"-failure.json",JSON.stringify(failure,null,2));
   throw error;
  }finally{
   if(output&&width===1024)await writeFile(output+"/webkit-repro-"+mode+"-"+width+"-events.json",JSON.stringify({mode,width,stage,route:page.url(),events,snapshot},null,2));
   release();await c.close();
  }
 }
}finally{await browser.close();}
