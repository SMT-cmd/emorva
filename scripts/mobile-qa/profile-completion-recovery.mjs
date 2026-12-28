import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
const origin=process.env.EMORVA_QA_URL||"http://127.0.0.1:4367";
assert.match(origin,/^http:\/\/(localhost|127\.0\.0\.1):\d+$/);
const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY?pathToFileURL(process.env.PLAYWRIGHT_ENTRY).href:"playwright");
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||"/usr/bin/chromium",args:["--no-sandbox"]});
try{
 for(const width of [320,390]){
  const c=await browser.newContext({viewport:{width,height:600},hasTouch:true,serviceWorkers:"block"});
  await c.route("https://**/*",r=>r.abort());
  let profile={public_name:"Fixture Agent",age_years:25,gender:"male",city:"Lagos",bio:"Synthetic fixture",visibility:"hidden"},intents=[],posts=0,failRead=false;
  await c.route(origin+"/api/**",async r=>{
   const path=new URL(r.request().url()).pathname,write=r.request().method()==="POST";
   if(path==="/api/email-signin")return r.fulfill({json:{signedIn:true,enabled:true}});
   if(path==="/api/telegram-web-signin")return r.fulfill({json:{signedIn:false,enabled:false}});
   if(path==="/api/credits")return r.fulfill({json:{currentAgent:{referralCode:"fixture-only",stock:0},application:{name:"Fixture agent",state:"approved"},agents:[],queue:[],requests:[],balance:0}});
   if(path==="/api/me"){
    if(!write){
     if(failRead){failRead=false;return r.fulfill({status:503,json:{error:"Synthetic read failure"}});}
     return r.fulfill({json:{id:"fixture",status:"pending",ageAssurance:"unverified",profile,intents,wallets:[],telegramOnboarding:{linked:false}}});
    }
    posts++;const data=r.request().postDataJSON();
    assert.equal(data.intents.length,16);assert.equal(data.discoverable,false);
    if(posts===1)return r.fulfill({status:400,json:{error:"Check those details."}});
    profile={...profile,public_name:data.name};intents=data.intents;failRead=true;
    return r.fulfill({json:{ok:true,discoverable:false}});
   }
   return r.fulfill({status:404,json:{error:"Fixture unavailable"}});
  });
  const p=await c.newPage(),form=p.locator(".member-form");
  await p.goto(origin+"/app?view=profile");
  await p.getByRole("heading",{name:"Your profile",exact:true}).waitFor();
  await form.getByRole("button",{name:"Continue",exact:true}).click();
  await form.getByRole("button",{name:"Continue",exact:true}).click();
  for(const group of ["Dating & romance","Friendship & social","Adult connections","Activities & fitness","Creators"]){
   await form.getByRole("button",{name:group,exact:true}).click();
   for(const checkbox of await form.locator(".member-options input").all())await checkbox.check();
  }
  await form.getByText("16 of 16 selected.",{exact:false}).waitFor();
  await form.getByRole("button",{name:"Continue",exact:true}).click();
  assert.equal(await form.getByRole("checkbox").isEnabled(),false);
  assert.equal(await form.getByRole("link",{name:"Open agent dashboard instead"}).getAttribute("href"),"/app/credits?from=agent#agent-sharing");
  await form.getByRole("button",{name:"Save profile",exact:true}).click();
  await form.getByRole("alert").getByText("Check those details.",{exact:true}).waitFor();
  await form.getByRole("button",{name:"Save profile",exact:true}).click();
  await form.getByRole("button",{name:"Check saved profile",exact:true}).waitFor();
  assert.equal(posts,2);
  await form.getByRole("button",{name:"Check saved profile",exact:true}).click();
  const dialog=p.getByRole("dialog",{name:"Profile saved."});
  await dialog.waitFor();
  await dialog.getByRole("link",{name:"Open agent dashboard",exact:true}).click();
  await p.waitForURL(url=>url.pathname==="/app/credits"&&url.hash==="#agent-sharing");
  assert.equal(posts,2,"status retry must not repeat a write");
  await c.close();
  console.log(width+"px: all 16 interests, inline save error, private profile, read-only recovery, agent exit");
 }
 for(const scenario of ["agent","member","crown"]){
  const c=await browser.newContext({viewport:{width:390,height:750},hasTouch:true,serviceWorkers:"block",reducedMotion:"reduce"});
  await c.route("https://**/*",r=>r.abort());
  let profile=null,posts=0;const agent=scenario==="agent",verified=!agent;
  await c.route(origin+"/api/**",async r=>{
   const path=new URL(r.request().url()).pathname,write=r.request().method()==="POST";
   if(path==="/api/email-signin")return r.fulfill({json:{signedIn:true,enabled:true}});
   if(path==="/api/telegram-web-signin")return r.fulfill({json:{signedIn:false,enabled:false}});
   if(path==="/api/credits")return r.fulfill({json:{currentAgent:agent?{referralCode:"fixture-only",stock:0}:null,application:agent?{name:"Fixture agent",state:"approved"}:null,agents:[],queue:[],requests:[],balance:0}});
   if(path==="/api/me"){
    if(!write)return r.fulfill({json:{id:"fixture",status:verified?"active":"pending",ageAssurance:verified?"passed":"unverified",profile,intents:[],wallets:[],telegramOnboarding:{linked:verified}}});
    posts++;const data=r.request().postDataJSON();assert.equal(data.discoverable,verified);assert.equal(data.intents.length,16);
    profile={public_name:data.name,age_years:data.age,gender:data.gender,city:data.city,bio:data.bio,visibility:verified?"discovery":"hidden"};
    return r.fulfill({json:{ok:true,discoverable:verified}});
   }
   return r.fulfill({status:404,json:{error:"Fixture unavailable"}});
  });
  const p=await c.newPage(),form=p.locator(".member-setup-card");
  await p.goto(origin+"/app?view=profile"+(scenario==="crown"?"&from=crown":""));
  await form.getByLabel("Display name").fill("New Fixture");
  await form.getByRole("button",{name:"Continue",exact:true}).click();
  await form.getByLabel("Age (years)").fill("25");
  await form.getByLabel("Gender").selectOption("female");
  await form.getByRole("button",{name:"Continue",exact:true}).click();
  await form.getByLabel("Town or city").fill("Lagos");
  await form.getByRole("button",{name:"Continue",exact:true}).click();
  await form.getByLabel("Describe yourself").fill("A synthetic profile.");
  const interests=form.locator(".member-interests");
  if(!await interests.getAttribute("open")&&scenario==="crown")await interests.locator("summary").click();
  for(const group of ["Dating & romance","Friendship & social","Adult connections","Activities & fitness","Creators"]){
   await interests.getByRole("button",{name:group,exact:true}).click();
   for(const checkbox of await interests.locator(".member-options input").all())await checkbox.check();
  }
  await interests.getByText("16 selected",{exact:true}).waitFor();
  await form.getByRole("button",{name:"Continue",exact:true}).click();
  if(verified)await form.getByRole("checkbox",{name:"Let eligible adults find my profile."}).check();
  else await form.getByRole("link",{name:"Open agent dashboard instead"}).waitFor();
  await form.getByRole("button",{name:"Save profile",exact:true}).click();
  const dialog=p.getByRole("dialog",{name:"Profile saved."});
  await dialog.waitFor();assert.equal(posts,1);
  if(agent){await dialog.getByRole("link",{name:"Open agent dashboard"}).click();await p.waitForURL(url=>url.pathname==="/app/credits");}
  else if(scenario==="crown"){await dialog.getByRole("link",{name:"Continue Crown"}).click();await p.waitForURL(url=>url.pathname==="/crown"&&url.hash==="#join-crown");}
  else {await dialog.getByRole("button",{name:"Back to Home"}).click();await p.getByRole("heading",{name:"Welcome, New Fixture"}).waitFor();}
  await c.close();
  console.log("First profile "+scenario+": confirmed save and correct destination.");
 }

}finally{await browser.close();}
