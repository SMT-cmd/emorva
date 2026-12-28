import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY?pathToFileURL(process.env.PLAYWRIGHT_ENTRY).href:"playwright-core");
const origin=process.env.EMORVA_QA_URL||"http://127.0.0.1:4187";
assert.match(origin,/^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/);
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH,args:["--no-sandbox"]});
const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:"block"});
let stage="initial";
let actions=[];
const miniToken="fixture-signed-init-data", start="link_"+"A".repeat(43);
const approvedId="abc4e653-8bda-4bc1-839f-0711e76ab4c4";
try{
 await context.route("**/*",async route=>{
  const url=new URL(route.request().url());
  if(url.origin!==origin)return route.abort();
  if(!url.pathname.startsWith("/api/"))return route.continue();
  if(url.pathname==="/api/email-signin")return route.fulfill({json:{enabled:true,signedIn:true,signupEnabled:true}});
  if(url.pathname==="/api/telegram-web-signin")return route.fulfill({json:{enabled:true,signedIn:false}});
  if(url.pathname==="/api/me")return route.fulfill({json:{id:"fixture",status:"pending",ageAssurance:"unverified",profile:null,intents:[],wallets:[]}});
  if(url.pathname==="/api/telegram-account-link"){
   if(route.request().method()==="POST"){
    const {action,...data}=route.request().postDataJSON();actions.push(action);
    if(action==="issue"){stage="issued";return route.fulfill({json:{id:approvedId,url:"https://t.me/EmorvaBot?start="+start}});}
    if(action==="claimBot"){
     assert.equal(route.request().headers().authorization,"tma "+miniToken);
     assert.deepEqual(data,{});
     stage="claimed";return route.fulfill({json:{claimed:true,telegramAccount:"501"}});
    }
    if(action==="confirm"){
     assert.deepEqual(data,{id:approvedId,telegramAccount:"501"});
     stage="confirmed";return route.fulfill({json:{linked:true}});
    }
   }
   return route.fulfill({json:{enabled:true,linked:stage==="confirmed",pending:stage==="issued"||stage==="claimed"?{id:approvedId,telegramAccount:stage==="claimed"?"501":null,expiresAt:Math.floor(Date.now()/1000)+600}:null}});
  }
  return route.fulfill({json:{}});
 });
 const page=await context.newPage();
 await page.goto(origin+"/app?view=profile&section=telegram");
 await page.getByRole("button",{name:"Link Telegram",exact:true}).click();
 const deep=page.getByRole("link",{name:"Open Telegram to verify"});
 assert.equal(await deep.getAttribute("href"),"https://t.me/EmorvaBot?start="+start);
 assert.equal(await page.getByRole("button",{name:"Approve link"}).count(),0);
 const mini=await context.newPage();
 await mini.addInitScript(initData=>{window.Telegram={WebApp:{initData,ready(){}}};},miniToken);
 await mini.goto(origin+"/app?entry=telegram-link");
 await mini.getByRole("heading",{name:"Link Telegram to Emorva"}).waitFor();
 await mini.getByRole("button",{name:"Use this Telegram account"}).click();
 await mini.getByText("Telegram account confirmed",{exact:true}).waitFor();
 assert.ok(!mini.url().includes(start));
 assert.deepEqual(actions,["issue","claimBot"]);
 await page.bringToFront();
 await page.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
 const approve=page.getByRole("button",{name:"Approve link"});
 await approve.waitFor();
 assert.deepEqual(actions,["issue","claimBot"],"refresh does not approve");
 await approve.click();
 await page.getByText("Telegram is linked.",{exact:false}).waitFor();
 assert.deepEqual(actions,["issue","claimBot","confirm"]);
 console.log("PASS mobile browser and simulated Telegram Web App: private bot deep link, no proof in Mini App URL/body, signed claim, explicit browser approval.");
}finally{await browser.close();}
