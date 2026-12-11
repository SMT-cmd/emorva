import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
const base=process.env.EMORVA_QA_URL||"http://127.0.0.1:4187";
assert.match(base,/^http:\/\/(127\.0\.0\.1|localhost):\d+$/);
const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY?pathToFileURL(process.env.PLAYWRIGHT_ENTRY).href:"playwright-core");
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||"/usr/bin/chromium",args:["--no-sandbox"]});
try{
 for(const [width,height] of [[320,568],[390,780],[430,850],[1024,768]]){
  const c=await browser.newContext({viewport:{width,height},hasTouch:width<768,reducedMotion:"reduce",serviceWorkers:"block"});
  await c.route("**/*",async r=>{
   const u=new URL(r.request().url());
   if(u.origin!==base)return r.abort();
   const states={
    "/api/founder-signin":{signedIn:false,provider:"supabase"},
    "/api/email-signin":{enabled:true,signedIn:false,signupEnabled:true},
    "/api/telegram-web-signin":{enabled:true,signedIn:false}
   };
   if(u.pathname in states)return r.fulfill({json:states[u.pathname]});
   return r.continue();
  });
  const p=await c.newPage();
  await p.goto(base+"/founder");
  const founder=p.getByRole("link",{name:"Sign in with email",exact:true});
  await founder.waitFor();
  const card=await p.getByRole("region",{name:"Founder access"}).boundingBox();
  assert.ok(card.y>height*.25&&card.y+card.height<height*.78,"Founder entry should sit in the usable centre at "+width);
  const dock=p.getByRole("navigation",{name:"App help and navigation"});
  const nav=await dock.boundingBox();
  assert.ok(nav.y+nav.height>=height-6&&nav.y<=height-44,"Entry navigation should sit at the bottom");
  assert.deepEqual(await dock.getByRole("link").allTextContents(),["Home","Safety","Privacy","Terms"]);
  assert.equal(await p.getByRole("navigation",{name:"Founder quick navigation"}).count(),0);
  assert.equal(await p.locator(".app-access-stage").evaluate(el=>getComputedStyle(el).animationName),"none");
  if(width===390&&process.env.EMORVA_ENTRY_SCREENSHOT)await p.screenshot({path:process.env.EMORVA_ENTRY_SCREENSHOT});
  await founder.click();
  await p.getByLabel("Email address").waitFor();
  assert.equal(new URL(p.url()).searchParams.get("next"),"founder");
  assert.equal(await dock.getByRole("link").count(),4);
  await p.getByLabel("Email address").focus();
  const primary=p.getByRole("button",{name:"Continue",exact:true});
  await primary.scrollIntoViewIfNeeded();
  assert.equal(await primary.isVisible(),true);
  for(const route of ["/app","/sign-in/telegram"]){
   await p.goto(base+route);
   await dock.waitFor();
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),route+" overflows at "+width);
  }
  await c.close();
  console.log(width+"px: centered Founder entry, public dock, safe Founder destination, reduced motion and entry layout passed");
 }
}finally{await browser.close();}
