import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
const origin=process.env.EMORVA_QA_URL||"http://127.0.0.1:4187";
assert.match(origin,/^http:\/\/(?:localhost|127\.0\.0\.1):\d+$/);
const {chromium,webkit}=await import(process.env.PLAYWRIGHT_ENTRY?pathToFileURL(process.env.PLAYWRIGHT_ENTRY).href:"playwright-core");
const engine=process.env.EMORVA_QA_ENGINE||"chromium";
assert.ok(["chromium","webkit"].includes(engine));
const browser=engine==="webkit"?await webkit.launch():await chromium.launch({executablePath:process.env.CHROMIUM_PATH||"/usr/bin/chromium",args:["--no-sandbox"]});
try{
 const context=await browser.newContext({viewport:{width:320,height:720},hasTouch:true,reducedMotion:"reduce",serviceWorkers:"block"});
 await context.route("https://**/*",r=>r.abort());
 let agePassed=false,searches=0,sent=[],searchedIntent="",searchedPool="";
 await context.route(origin+"/api/**",r=>{
  const path=new URL(r.request().url()).pathname;
  const ok=value=>r.fulfill({json:value});
  if(path==="/api/email-signin")return ok({enabled:true,signedIn:true});
  if(path==="/api/telegram-web-signin")return ok({enabled:false,signedIn:false});
  if(path==="/api/me")return ok({id:"demo",status:agePassed?"active":"pending",ageAssurance:agePassed?"passed":"unverified",profile:{city:"Lagos",visibility:"hidden"},intents:[],wallets:[{kind:"search",balance:10,reserved:0}]});
  if(path==="/api/age-assurance")return ok({enabled:true,state:"unverified"});
  if(path==="/api/member-report"||path==="/api/member-blocking")return ok({enabled:true,items:[]});
  if(path==="/api/search"){
   searches++;
   searchedIntent=r.request().postDataJSON().intent;
   searchedPool=r.request().postDataJSON().pool;
   return ok({matches:[
    {id:"one",name:"Profile One",age:29,city:"Lagos",bio:"Synthetic",identityStatus:"verified"},
    {id:"two",name:"Profile Two",age:30,city:"Lagos",bio:"Synthetic",identityStatus:"unverified"}
   ]});
  }
  if(path==="/api/introductions"){
   if(r.request().method()==="GET")return ok({requests:[],checkoutAvailable:false});
   sent.push(r.request().postDataJSON());
   return ok({ok:true,id:"example-request"});
  }
  return r.fulfill({status:404,json:{}});
 });
 const page=await context.newPage();
 await page.goto(origin+"/app?view=discover");
 await page.getByRole("heading",{name:"Finish your age check first"}).waitFor();
 assert.equal(await page.getByRole("button",{name:"Find compatible people"}).count(),0);
 await page.getByRole("button",{name:"Go to profile"}).click();
 await page.getByRole("region",{name:"Age verification"}).waitFor();
 assert.equal(searches,0);
 agePassed=true;
 await page.reload();
 await page.getByRole("button",{name:"Open Discover",exact:true}).click();
 const scope=page.getByLabel("Where to search",{exact:true});
 assert.equal(await scope.inputValue(),"explore");
 await scope.selectOption("own_agent");
 await page.getByRole("button",{name:"Continue",exact:true}).click();
 await page.getByRole("button",{name:"Continue",exact:true}).click();
 assert.equal(searches,0);
 await page.getByRole("button",{name:"Find compatible people"}).click();
 const results=page.getByRole("region",{name:"Search results"});
 await results.getByRole("heading",{name:"Profile One, 29"}).waitFor();
 assert.equal(searchedPool,"own_agent");
 assert.equal(await results.getByRole("article").count(),1);
 await results.getByRole("button",{name:"Report profile"}).waitFor();
 await results.getByRole("button",{name:"Block account"}).waitFor();
 await results.getByRole("button",{name:"Next profile"}).click();
 await results.getByRole("heading",{name:"Profile Two, 30"}).waitFor();
 await page.waitForFunction(()=>document.activeElement?.id==="discover-result-title");
 await page.getByRole("button",{name:"Edit search preferences"}).click();
 const changed=await page.getByLabel("Connection type").locator("option").evaluateAll((items,original)=>items.map(item=>item.value).find(value=>value!==original),searchedIntent);
 assert.ok(changed);
 await page.getByLabel("Connection type").selectOption(changed);
 await page.getByRole("button",{name:"Return to search results"}).click();
 await results.getByRole("button",{name:"Show interest"}).click();
 await page.getByRole("dialog",{name:"Interest sent",exact:true}).getByRole("button",{name:"Done",exact:true}).click();
 await results.getByText("Interest sent",{exact:true}).waitFor();
 assert.deepEqual(sent,[{recipientId:"two",intent:searchedIntent}]);
 assert.equal(searches,1,"Moving between results does not spend another search");
 await results.getByRole("button",{name:"Previous profile"}).click();
 await results.getByRole("heading",{name:"Profile One, 29"}).waitFor();
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 await page.getByRole("navigation",{name:"Member space"}).getByRole("button",{name:"Requests"}).click();
 await page.getByRole("heading",{name:"No introductions yet"}).waitFor();
 await page.getByRole("button",{name:"Open Discover",exact:true}).waitFor();
 console.log("Member flagship: age gate, profile focus, one result, safety controls, retained search intent, no extra credit operation, and requests empty action passed at 320px.");
}finally{await browser.close();}
