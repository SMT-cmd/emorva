import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
const origin=process.env.EMORVA_QA_URL||"http://127.0.0.1:4374";
assert.match(origin,/^http:\/\/(localhost|127\.0\.0\.1):\d+$/);
const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY?pathToFileURL(process.env.PLAYWRIGHT_ENTRY).href:"playwright");
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||"/usr/bin/chromium",args:["--no-sandbox"]});
try{
 for(const width of [320,390]){
  const c=await browser.newContext({viewport:{width,height:720},hasTouch:true,serviceWorkers:"block"});
  await c.route("https://**/*",r=>r.abort());
  let releaseCheck,startedCheck;const held=new Promise(resolve=>releaseCheck=resolve),started=new Promise(resolve=>startedCheck=resolve);
  let agePosts=0,profilePosts=0;
  await c.route(origin+"/api/**",async r=>{
   const path=new URL(r.request().url()).pathname,write=r.request().method()==="POST";
   if(path==="/api/email-signin")return r.fulfill({json:{enabled:true,signedIn:true}});
   if(path==="/api/telegram-web-signin")return r.fulfill({json:{enabled:false,signedIn:false}});
   if(path==="/api/credits")return r.fulfill({json:{application:{state:"approved",name:"Fixture"},directConnections:true,onboarding:{state:"age-review-required"},agents:[],requests:[],queue:[],balance:0,currentAgent:null}});
   if(path==="/api/me"){if(write)profilePosts++;return r.fulfill({json:{id:"fixture",status:"pending",ageAssurance:"failed",profile:{public_name:"Fixture",age_years:25,gender:"male",city:"Lagos",visibility:"hidden"},intents:[],wallets:[],telegramOnboarding:{linked:true}}});}
   if(path==="/api/age-assurance"){
    if(write){agePosts++;assert.equal(r.request().postDataJSON().action,"check");startedCheck();await held;try{return await r.fulfill({json:{state:"failed"}});}catch{return;}}
    return r.fulfill({json:{enabled:true,state:"pending"}});
   }
   return r.fulfill({status:404,json:{error:"Fixture unavailable"}});
  });
  const p=await c.newPage();
  await p.goto(origin+"/app?view=profile&age-check=return&from=crown#age-verification");
  await started;
  await p.getByRole("button",{name:"Continue with private profile"}).click({timeout:1500});
  await p.getByRole("heading",{name:"Your profile",exact:true}).waitFor();
  assert.equal(new URL(p.url()).searchParams.has("age-check"),false);assert.equal(new URL(p.url()).searchParams.get("from"),"crown");
  releaseCheck();
  await p.reload();
  await p.getByRole("heading",{name:"Your profile",exact:true}).waitFor();
  await p.goBack();await p.getByRole("heading",{name:"Member age verification",exact:true}).waitFor();
  await p.goForward();await p.getByRole("heading",{name:"Your profile",exact:true}).waitFor();
  assert.equal(profilePosts,0);
  assert.ok(agePosts>=1);
  await c.close();
  console.log(width+"px: private profile usable even during pending verification, route/context maintained");
 }
 for(const mode of ["native","legacy","manual","locked"]){
  const c=await browser.newContext({viewport:{width:320,height:720},hasTouch:true,serviceWorkers:"block"});
  await c.route("https://**/*",r=>r.abort());
  await c.addInitScript(mode=>{
   Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async v=>{if(mode==="native"){window.copied=v;return;}throw new DOMException("Clipboard denied","NotAllowedError");}}});
   document.execCommand=cmd=>{if(mode==="legacy"&&cmd==="copy"){window.copied=document.activeElement?.value;return true;}return false;};
  },mode);
  await c.route(origin+"/api/**",r=>{
   const path=new URL(r.request().url()).pathname;
   if(path==="/api/credits")return r.fulfill({json:{application:{state:"approved",name:"Fixture"},directConnections:true,onboarding:mode==="locked"?{state:"age-review-required"}:{state:"verification-required",recruitmentSlug:"fixture-agent"},currentAgent:null,agents:[],requests:[],queue:[],balance:0}});
   return r.fulfill({status:404,json:{error:"Fixture unavailable"}});
  });
  const p=await c.newPage();await p.goto(origin+"/app/credits#agent-sharing");
  if(mode==="locked"){
   await p.getByRole("link",{name:"Review age verification"}).waitFor();
   assert.equal(await p.getByRole("button",{name:"Copy link",exact:true}).count(),0);
  }else{
   const cards=p.locator(".referral-share");await cards.first().waitFor();assert.equal(await cards.count(),2);
   for(const [i,url] of ["https://emorva.afrinethub.com.ng/fixture-agent","https://emorva.afrinethub.com.ng/fixture-agent/crown"].entries()){
    const card=cards.nth(i),input=card.getByRole("textbox");
    assert.equal(await input.inputValue(),url);
    await card.getByRole("button",{name:"Copy link",exact:true}).click();
    if(mode==="manual"){
     await card.getByText("Select and copy the link manually.",{exact:false}).waitFor();
     assert.equal(await input.evaluate(el=>el.selectionStart===0&&el.selectionEnd===el.value.length),true);
     assert.equal(await p.evaluate(()=>window.copied),undefined);
    }else{
     await card.getByText("copied.",{exact:false}).waitFor();
     assert.equal(await p.evaluate(()=>window.copied),url);
    }
   }
  }
  await c.close();console.log("Agent link mode "+mode+" passed");
 }
}finally{await browser.close();}
