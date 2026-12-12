import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
const origin=process.env.EMORVA_QA_URL||"http://127.0.0.1:4187";
assert.match(origin,/^http:\/\/(?:localhost|127\.0\.0\.1):\d+$/);
const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY?pathToFileURL(process.env.PLAYWRIGHT_ENTRY).href:"playwright-core");
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||"/usr/bin/chromium",args:["--no-sandbox"]});
try {
 for(const width of [320,390,1024]){
  const context=await browser.newContext({viewport:{width,height:780},hasTouch:width<768,serviceWorkers:"block"});
  await context.route("https://**/*",r=>r.abort());
  let profile=null,posts=0;
  const checked=width===1024;
  await context.route(origin+"/api/**",r=>{
   const path=new URL(r.request().url()).pathname;
   if(path==="/api/email-signin")return r.fulfill({json:{enabled:true,signedIn:true}});
   if(path==="/api/telegram-web-signin")return r.fulfill({json:{enabled:false,signedIn:false}});
   if(path==="/api/age-assurance")return r.fulfill({json:{enabled:true,state:"unverified"}});
   if(path==="/api/me"){
    if(r.request().method()==="GET")return r.fulfill({json:{id:"synthetic",status:checked?"active":"pending",ageAssurance:checked?"passed":"unverified",profile,intents:[],wallets:[]}});
    posts++;
    const data=r.request().postDataJSON();
    assert.deepEqual(data,{name:"Test Member",age:25,city:"Lagos",stateRegion:"",localGovernment:"",area:"",bio:"",intents:[],discoverable:checked});
    profile={public_name:data.name,age_years:data.age,city:data.city,visibility:checked?"discovery":"hidden"};
    return width===390?r.abort():r.fulfill({json:{ok:true,discoverable:checked}});
   }
   return r.fulfill({status:404,json:{}});
  });
  const page=await context.newPage();
  await page.goto(origin+"/app");
 const setupProgress=page.getByRole("progressbar",{name:"Account setup",exact:true});await setupProgress.waitFor();
 assert.equal(await setupProgress.getAttribute("aria-valuenow"),checked?"1":"0");
 if(checked)await page.getByRole("button",{name:"Complete profile",exact:true}).click();
 else {await page.getByRole("button",{name:"Continue age check",exact:true}).click();await page.getByRole("button",{name:"Continue with private profile",exact:true}).click();}
  const wizard=page.locator(".member-setup-card");
  await wizard.getByText("Profile setup · Step 1 of 4").waitFor();
 assert.equal(await page.getByRole("navigation",{name:"Profile sections"}).count(),0);
  await wizard.getByRole("button",{name:"Continue"}).click();
  await wizard.getByRole("alert").getByText("Enter at least 2 characters for your display name.").waitFor();
  await wizard.getByLabel("Display name").fill("Test Member");
  await wizard.getByRole("button",{name:"Continue"}).click();
  await page.waitForFunction(()=>document.activeElement?.id==="profile-setup-title");
  await wizard.getByLabel("Age (years)").fill("17");
  await wizard.getByRole("button",{name:"Continue"}).click();
  await wizard.getByRole("alert").getByText("Enter your age in whole years, from 18 to 99.").waitFor();
  await wizard.getByLabel("Age (years)").fill("25");
  await wizard.getByRole("button",{name:"Continue"}).click();
  await wizard.getByLabel("Town or city").fill("Lagos");
  await wizard.getByRole("button",{name:"Back"}).click();
  assert.equal(await wizard.getByLabel("Age (years)").inputValue(),"25");
  await wizard.getByRole("button",{name:"Continue"}).click();
  assert.equal(await wizard.getByLabel("Town or city").inputValue(),"Lagos");
  await wizard.getByRole("button",{name:"Continue"}).click();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  if(checked)await wizard.getByRole("checkbox",{name:"Let eligible adults find my profile."}).check();
  else {
   await wizard.getByText("Your profile will stay hidden.",{exact:false}).waitFor();
   assert.equal(await wizard.getByRole("checkbox").count(),0);
  }
  if(width===320){
   await context.setOffline(true);
   await wizard.getByText("Your draft is still here. Reconnect to save it.").waitFor();
   assert.equal(await wizard.getByRole("button",{name:"Save profile"}).isEnabled(),false);
   await context.setOffline(false);
  }
  assert.equal(posts,0);
  await wizard.getByRole("button",{name:"Save profile"}).click();
  if(width===390){
   await wizard.getByText("We couldn’t confirm the save.",{exact:false}).waitFor();
   assert.equal(await wizard.getByRole("button",{name:"Save profile"}).count(),0);
   await wizard.getByRole("button",{name:"Check saved profile"}).click();
  }
  await page.getByRole("dialog",{name:"Profile saved."}).waitFor();
  assert.equal(posts,1);
  assert.equal(await wizard.count(),0);
  await page.reload();
  await page.getByLabel("Display name",{exact:true}).waitFor();
  assert.equal(await wizard.count(),0,"Returning members can edit without repeating setup");
  await context.close();
  console.log("Flagship member setup passed at "+width+"px.");
 }
}finally{await browser.close();}
