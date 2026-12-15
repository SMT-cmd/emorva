import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {resolve,sep} from "node:path";
import {pathToFileURL} from "node:url";

// Offline browser evidence only. Build with this exact fixture origin; every
// request is fulfilled locally or aborted before it can reach a provider.
const origin="https://emorva-review-fixture.pages.dev";
const dist=resolve(process.env.EMORVA_QA_DIST||"dist");
const {chromium,webkit}=await import(process.env.PLAYWRIGHT_ENTRY?pathToFileURL(process.env.PLAYWRIGHT_ENTRY).href:"playwright-core");
const engine=process.env.EMORVA_QA_ENGINE==="webkit"?webkit:chromium;
const browser=await engine.launch(engine===chromium?{
 executablePath:process.env.CHROMIUM_PATH,args:["--no-sandbox"],
}:{});
const id="e7a1258d-b7ce-4718-93e6-069ecb184b4a",expires=new Date(Date.now()+3_600_000);
const ref="EMORVA-TEST-abcdefghijklmnopqrst",writes=[];
try{
 for(const scope of ["same_agent","cross_agent"]){
  const context=await browser.newContext({viewport:{width:390,height:820},hasTouch:true,reducedMotion:"reduce",serviceWorkers:"block"});
  await context.route("**/*",async route=>{
   const req=route.request(),u=new URL(req.url()),p=u.pathname;
   if(u.origin!==origin)return route.abort();
   if(!p.startsWith("/api/")){
    const file=p==="/app"?resolve(dist,"index.html"):resolve(dist,"."+p);
    if(!file.startsWith(dist+sep))return route.abort();
    const contentType=file.endsWith(".js")?"text/javascript":file.endsWith(".css")?"text/css":file.endsWith(".html")?"text/html":undefined;
    try{return await route.fulfill({body:await readFile(file),contentType});}catch{return route.fulfill({status:404});}
   }
   const json=(value,status=200)=>route.fulfill({json:value,status});
   if(p==="/api/email-signin")return json({enabled:true,signedIn:true});
   if(p==="/api/telegram-web-signin")return json({enabled:false,signedIn:false});
   if(p==="/api/me")return json({status:"active",ageAssurance:"passed",identityVerification:"verified",profile:null,intents:[],wallets:[]});
   if(p==="/api/introductions")return json({checkoutAvailable:true,requests:[{id,intent_id:"friendship",state:"pending_payment",direction:"sent",websiteCheckout:true,expires_at:expires.toISOString()}]});
   if(p==="/api/website-checkout"){
    const {action,connectionId}=req.postDataJSON();
    assert.equal(connectionId,id);
    if(action==="payment_options")return json({scope});
    writes.push([scope,action]);
    return json({error:"Fixture blocks payment mutations"},409);
   }
   if(p==="/api/cash-wallet-spend-test"){
    writes.push([scope,"wallet"]);
    return json({available:true,mode:"test"});
   }
   if(p==="/api/direct-payment-test"){
    const {action,connectionId}=req.postDataJSON();
    assert.equal(connectionId,id);
    if(action==="capability")return json({available:true,mode:"test"});
    if(action==="quote"){
     const cross=scope==="cross_agent";
     const baseKobo=cross?600000:500000,processingFeeKobo=cross?19290:17767;
     return json({status:"quoted_test_only",reference:ref,currency:"NGN",scope:cross?"wide":"local",baseKobo,processingFeeKobo,totalKobo:baseKobo+processingFeeKobo,expiresAt:expires.getTime()});
    }
    writes.push([scope,action]);return json({error:"Fixture blocks payment mutations"},409);
   }
   return json({error:"Not in fixture"},404);
  });
  try{
   const page=await context.newPage();
   await page.goto(origin+"/app?view=requests");
   const secure=page.getByRole("button",{name:"Secure payment",exact:true});
   await secure.waitFor();
   assert.equal(await page.getByRole("button",{name:"Review connection fee"}).count(),scope==="same_agent"?1:0);
   assert.equal(await page.getByRole("button",{name:/cash wallet/i}).count(),0);
   await secure.click();
   const review=page.getByRole("dialog",{name:"Review secure payment"});
   await review.waitFor();
   assert.match(await review.innerText(),scope==="cross_agent"?/₦6,000\.00/:/₦5,000\.00/);
   assert.match(await review.innerText(),/No real money moves/);
   await page.keyboard.press("Escape");
   await review.waitFor({state:"detached"});
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  }finally{await context.close();}
 }
 assert.deepEqual(writes,[],"Reviewing either quote must not write credits, spend cash wallet, or start a payment.");
 console.log("Only same-agent connections show tokens. Both scopes show the isolated Secure payment quote; no mutation occurred.");
}finally{await browser.close();}
