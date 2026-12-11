import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
const origin=process.env.EMORVA_QA_URL||"http://127.0.0.1:4187";
assert.match(origin,/^http:\/\/(?:localhost|127\.0\.0\.1):\d+$/);
const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY?pathToFileURL(process.env.PLAYWRIGHT_ENTRY).href:"playwright-core");
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||"/usr/bin/chromium",args:["--no-sandbox"]});
try{
 for(const width of [320,390,1280]){
  const context=await browser.newContext({viewport:{width,height:780},hasTouch:width<768,reducedMotion:"reduce",serviceWorkers:"block"});
  await context.route("https://**/*",r=>r.abort());
  const first="3bbce8f9-e4d9-417c-8f2e-964047a36f10",expired="804dc525-e3a2-46d7-b3dc-aaf28f1f5d1a",mutual="e781ffac-5102-46f5-94f4-5771d1e1b1d8";
  let mediaReads=0,postCount=0,availabilityReads=0;
  await context.route(origin+"/api/**",r=>{
   const req=r.request(),path=new URL(req.url()).pathname;
   const ok=json=>r.fulfill({json});
   if(req.method()!=="GET"){postCount++;return r.fulfill({status:400,json:{error:"Unexpected write."}});}
   if(path==="/api/email-signin")return ok({enabled:true,signedIn:true});
   if(path==="/api/telegram-web-signin")return ok({enabled:false,signedIn:false});
   if(path==="/api/me")return ok({id:"synthetic",status:"active",ageAssurance:"passed",profile:{public_name:"Test Member",age_years:25,city:"Lagos",visibility:"hidden"},intents:[],wallets:[]});
   if(path==="/api/free-availability"){
    availabilityReads++;
    return availabilityReads===1?r.fulfill({status:503,json:{}}):ok({available:false,endsAt:null});
   }
   if(path==="/api/profile-media"){mediaReads++;return ok({enabled:true,canUpload:true,canWithdraw:true,media:[]});}
   if(path==="/api/member-blocking")return ok({enabled:true,managed:true,items:[]});
   if(path==="/api/member-report")return ok({enabled:true});
   if(path==="/api/contact-consent")return ok({available:true,approved:false,contact:null});
   if(path==="/api/introductions")return ok({checkoutAvailable:false,requests:[
    {id:first,intent_id:"fwb",state:"requested",direction:"received",expires_at:"2099-01-01T00:00:00Z",websiteCheckout:true},
    {id:expired,intent_id:"fwb",state:"requested",direction:"received",expires_at:"2020-01-01T00:00:00Z",websiteCheckout:true},
    {id:mutual,intent_id:"fwb",state:"pending_payment",direction:"sent",expires_at:"2099-01-01T00:00:00Z",websiteCheckout:true},
   ]});
   return r.fulfill({status:404,json:{}});
  });
  const page=await context.newPage();
  await page.goto(origin+"/app?view=profile");
  const nav=page.getByRole("navigation",{name:"Profile sections"});
  await page.getByRole("heading",{name:"Your profile",exact:true}).waitFor();
  assert.equal(await page.getByRole("heading",{name:"Account",exact:true}).count(),0);
  assert.equal(mediaReads,0);
  await nav.getByRole("button",{name:"Availability",exact:true}).click();
  await page.getByText("Couldn’t check your availability.",{exact:true}).waitFor();
  await page.getByRole("button",{name:"Try again",exact:true}).click();
  await page.getByText("Not available for introductions.",{exact:false}).first().waitFor();
  await nav.getByRole("button",{name:"Photos & videos",exact:true}).click();
  await page.getByRole("heading",{name:"Photos & videos",exact:true}).waitFor();
  await page.getByRole("region",{name:"Private profile media"}).waitFor();
  assert.equal(await page.getByLabel("Display name",{exact:true}).count(),0);
  await page.goBack();
  await page.getByRole("heading",{name:"Availability",exact:true}).waitFor();
  await page.goto(origin+"/app?view=profile#private-details");
  await page.getByRole("heading",{name:"Privacy and blocked accounts",exact:true}).waitFor();
 await page.getByRole("button",{name:"Back to Account",exact:false}).click();
 await page.getByRole("heading",{name:"Account",exact:true}).waitFor();
  await page.goto(origin+"/app?view=requests#connection-"+mutual);
  const picker=page.getByLabel("Choose a request");
  await picker.waitFor();
  assert.equal(await picker.inputValue(),mutual);
  await page.waitForFunction(id=>document.activeElement?.id==="connection-"+id,mutual);
  assert.equal(await page.locator(".member-request").count(),1);
  await page.getByText("Paid connections aren’t open yet.",{exact:false}).waitFor();
  await page.getByRole("button",{name:"Block account"}).waitFor();
  await picker.selectOption(expired);
  await page.getByText("Received · Expired",{exact:true}).waitFor();
  assert.equal(await page.getByRole("button",{name:"Accept interest"}).count(),0);
  await page.goBack();
  assert.equal(await picker.inputValue(),mutual);
  await picker.selectOption(first);
  await page.getByRole("button",{name:"Accept interest"}).waitFor();
  assert.equal(await page.locator(".member-request").count(),1);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.equal(postCount,0);
  await context.close();
  console.log(width+"px compact profile/requests, read-only switching, and exact checkout return passed.");
 }
}finally{await browser.close();}
