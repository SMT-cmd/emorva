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
    assert.deepEqual(data,{name:"Test Member",age:25,gender:"female",city:"Lagos",stateRegion:"",localGovernment:"",area:"",bio:"",intents:[],autoDiscovery:true,discoverable:false});
    profile={public_name:data.name,age_years:data.age,city:data.city,gender:data.gender,visibility:"hidden"};
    return width===390?r.abort():r.fulfill({json:{ok:true,discoverable:false}});
   }
   return r.fulfill({status:404,json:{}});
  });
  const page=await context.newPage();
  await page.goto(origin+"/app");
 const setupProgress=page.getByRole("progressbar",{name:"Account setup",exact:true});await setupProgress.waitFor();
 assert.equal(await setupProgress.getAttribute("aria-valuenow"),checked?"1":"0");
 await page.getByRole("button",{name:"Set up profile",exact:true}).click();
 const wizard=page.locator("form.quick-profile");
 await wizard.waitFor();
 assert.equal(await page.getByRole("navigation",{name:"Profile sections"}).count(),0);
 await wizard.getByLabel("Display name").fill("Test Member");
 const age=wizard.getByLabel("Age in years");
 await age.fill("17");
 await wizard.getByLabel("Gender").selectOption("female");
 await wizard.getByLabel("Town or city").fill("Lagos");
 assert.equal(await age.evaluate(el=>el.checkValidity()),false);
 await wizard.getByRole("button",{name:"Save profile"}).click();
 assert.equal(posts,0);
 await age.fill("25");
 assert.equal(await age.evaluate(el=>el.checkValidity()),true);
 assert.equal(await wizard.getByLabel("Town or city").inputValue(),"Lagos");
 assert.equal(await wizard.getByRole("checkbox",{name:"Show me in Discover when I’m ready"}).isChecked(),true);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  if(width===320){
   await context.setOffline(true);
   await wizard.getByText("Reconnect to save. Your draft is still here.").waitFor();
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
