import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";

const origin=process.env.QA_BASE_URL||"http://127.0.0.1:4279";
assert.match(origin,/^http:\/\/(127\.0\.0\.1|localhost):\d+$/,"Run the wallet fixture locally.");
const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY?pathToFileURL(process.env.PLAYWRIGHT_ENTRY).href:"playwright-core");
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||process.env.CHROMIUM_EXECUTABLE||"/usr/bin/chromium",args:["--no-sandbox"]});
const id="e7a1258d-b7ce-4718-93e6-069ecb184b4a";
const future=new Date(Date.now()+3_600_000).toISOString();
try{
 const context=await browser.newContext({viewport:{width:390,height:820},hasTouch:true,reducedMotion:"reduce",serviceWorkers:"block"});
 const writes=[];
 let balance=3750,requests=[],scope="same_agent";
 const wallet=()=>({application:null,currentAgent:null,selected:{id:"fixture",name:"Fixture agent",active:1},agents:[],balance,requests,queue:[],canTopUp:true,canFulfil:false});
 await context.route("**/*",async route=>{
  const request=route.request(), url=new URL(request.url()), path=url.pathname;
  if(url.origin!==origin)return route.abort();
  if(!path.startsWith("/api/"))return route.continue();
  assert.equal(url.hash,"","Navigation context should never reach the server");
  if(path==="/api/email-signin")return route.fulfill({json:{enabled:true,signedIn:true}});
  if(path==="/api/telegram-web-signin")return route.fulfill({json:{enabled:false,signedIn:false}});
  if(path==="/api/me")return route.fulfill({json:{status:"active",ageAssurance:"passed",identityVerification:"verified",profile:null,intents:[],wallets:[]}});
  if(path==="/api/introductions")return route.fulfill({json:{checkoutAvailable:true,requests:[{id,intent_id:"fwb",state:"pending_payment",direction:"sent",websiteCheckout:true,checkoutMode:"two_payer",expires_at:future}]}});
  if(path==="/api/website-checkout"){
   const data=request.postDataJSON();
   if(data.action==="payment_options")return route.fulfill({json:{scope}});
   writes.push(data);
   assert.equal(data.action,"quote");
   return route.fulfill({json:{quoteId:id,units:5000,balance,shortfall:Math.max(0,5000-balance),checkoutMode:"two_payer",role:"finder",expiresAt:future}});
  }
  if(path==="/api/credits"){
   assert.equal(url.search,"","Checkout hint must not become an agent-facing input");
   if(request.method()==="POST"){
    const data=request.postDataJSON();
    writes.push(data);
    requests=[{id:data.requestId,units:data.units,state:"requested",receiptId:null}];
    return route.fulfill({json:{...wallet(),request:requests[0]}});
   }
   return route.fulfill({json:wallet()});
  }
  return route.fulfill({status:404,json:{error:"Not part of fixture"}});
 });
 const page=await context.newPage();
 await page.goto(origin+"/app?view=requests");
 await page.getByRole("button",{name:"Review connection fee"}).click();
 const fee=page.getByRole("dialog",{name:"Review connection fee",exact:true});
 await fee.waitFor();assert.equal(await fee.evaluate(el=>el.matches(":modal")),true);
 await fee.getByRole("link",{name:"Open your website wallet"}).click();
 await page.waitForURL(url=>url.pathname==="/app/credits"&&url.search===""&&url.hash.includes("credits=1250"));
 await page.getByRole("link",{name:"Request top-up",exact:false}).click();
 const amount=page.getByRole("spinbutton",{name:"Credit units"});
 await amount.waitFor();
 assert.equal(await amount.inputValue(),"1250");
 assert.deepEqual(writes,[{action:"quote",connectionId:id}],"Viewing the wallet must not request or charge credits");
 await amount.fill("1300");
 await page.getByRole("button",{name:"Request top-up"}).click();
 await page.getByRole("dialog",{name:"Top-up requested."}).getByRole("button",{name:"Done"}).click();
 await page.locator("dialog.app-completion").waitFor({state:"detached"});
 await page.getByRole("navigation",{name:"Wallet sections"}).getByRole("link",{name:"Agent",exact:true}).click();
 assert.equal(await page.getByText("Top-up requested.",{exact:true}).count(),0);
 assert.equal(writes[1].action,"request");
 assert.equal(writes[1].units,1300);
 assert.deepEqual(Object.keys(writes[1]).sort(),["action","requestId","units"]);
 balance=5050;
 await page.getByRole("link",{name:"Back to connection"}).click();
 await page.waitForURL(origin+"/app?view=requests#connection-"+id);
 await page.waitForFunction(id=>document.activeElement?.id==="connection-"+id,id);
 await page.getByRole("button",{name:"Review connection fee"}).click();
 await fee.getByRole("button",{name:"Confirm 5,000-credit fee"}).waitFor();
 await page.keyboard.press("Escape");await fee.waitFor({state:"detached"});
 assert.equal(writes.length,3,"Closing a quote cannot charge credits");
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 scope="cross_agent";
 await page.reload();
 await page.getByText("Secure payment is not available yet.",{exact:true}).waitFor();
 assert.equal(await page.getByRole("button",{name:"Review connection fee"}).count(),0);
 assert.equal(await page.getByRole("button",{name:/cash wallet/i}).count(),0);
 assert.equal(writes.length,3,"An unavailable cross-agent connection must not quote or debit tokens");
 console.log("Cross-agent checkout hides both wallets while secure payment is unavailable.");
 console.log("Mobile wallet retains the editable shortfall, requests credits only on confirmation, and returns to the exact connection without settling it.");
}finally{await browser.close();}
