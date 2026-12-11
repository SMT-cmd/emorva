import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
const origin=process.env.EMORVA_QA_URL||"http://127.0.0.1:4187";
assert.match(origin,/^http:\/\/(?:localhost|127\.0\.0\.1):\d+$/);
const {chromium}=process.env.PLAYWRIGHT_ENTRY?await import(pathToFileURL(process.env.PLAYWRIGHT_ENTRY).href):await import("playwright-core");
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||"/usr/bin/chromium",args:["--no-sandbox"]});
try{
 const context=await browser.newContext({viewport:{width:390,height:780},hasTouch:true,reducedMotion:"reduce",serviceWorkers:"block"});
 await context.route("https://**/*",r=>r.abort());
 let email="error",member="available",search="empty",submits=0,reports=0;
 let blocked=false;
 const connectionId="675473fe-d0d6-4bfa-b29a-90d605042927";
 let settled=false,confirmed=0,allowContact=false,checkoutAvailable=false;
 await context.route(origin+"/api/**",r=>{
  const path=new URL(r.request().url()).pathname;
  if(path==="/api/email-signin")return r.fulfill({status:email==="error"?503:200,json:email==="error"?{error:"Fixture unavailable"}:{enabled:true,signedIn:email==="signedin"}});
  if(path==="/api/telegram-web-signin")return r.fulfill({json:{enabled:true,signedIn:false}});
  if(path==="/api/me")return r.fulfill(member==="expired"?{status:401,json:{error:"Session ended"}}:{json:{id:"fixture",status:"active",ageAssurance:"passed",identityVerification:"verified",profile:{public_name:"Fixture",age_years:27,city:"Lagos",visibility:"discovery"},wallets:[],intents:[]}});
  if(path==="/api/member-blocking"){
   if(r.request().method()==="POST"){
    const action=r.request().postDataJSON().action;
    blocked=action==="block";
    return r.fulfill({json:{blocked}});
   }
   return r.fulfill({json:{enabled:true,managed:true,items:blocked?[{memberId:"report-fixture",createdAt:"2026-12-10 21:00:00"}]:[]}});
  }
  if(path==="/api/member-report"){
   if(r.request().method()==="GET")return r.fulfill({json:{enabled:true}});
   const body=r.request().postDataJSON();
   assert.equal(body.kind,"unsafe_behavior");assert.equal(body.memberId,"report-fixture");reports++;
   return r.fulfill({json:{received:true}});
  }
  if(path==="/api/search"){
   submits++;
   return r.fulfill(search==="error"?{status:503,json:{error:"Fixture unavailable"}}:{json:{matches:search==="person"?[{id:"report-fixture",name:"Example Profile",age:28,city:"Lagos",bio:"Synthetic",identityStatus:"verified"}]:[]}});
  }
  if(path==="/api/free-availability")return r.fulfill({json:{available:false,endsAt:null}});
  if(path==="/api/introductions")return r.fulfill({json:{checkoutAvailable,requests:[
   {id:connectionId,intent_id:"fwb",state:settled?"completed":"pending_payment",direction:"sent",expires_at:"2099-01-01T00:00:00Z",websiteCheckout:true},
   {id:"expired",intent_id:"fwb",state:"requested",direction:"received",expires_at:"2020-01-01 00:00:00",websiteCheckout:true},
  ]}});
  if(path==="/api/website-checkout"){
   const body=r.request().postDataJSON();
   assert.equal(body.connectionId,connectionId);
   if(body.action==="quote")return r.fulfill({json:{quoteId:"synthetic-quote",units:500,balance:650,shortfall:0}});
   assert.deepEqual(body,{action:"settle",connectionId,quoteId:"synthetic-quote",confirmed:true});
   confirmed++;settled=true;
   return r.abort();
  }
  if(path==="/api/connection-receipt")return r.fulfill({json:{state:"charged",receipt:{id:"synthetic-receipt",units:500,chargedAt:"2026-12-01T10:00:00Z"}}});
  if(path==="/api/contact-consent"){
   if(r.request().method()==="POST"){
    const body=r.request().postDataJSON();
    assert.equal(body.introductionId,connectionId);
    allowContact=body.approve;
    return r.fulfill({json:{ok:true,approved:allowContact}});
   }
   return r.fulfill({json:{available:true,approved:allowContact,contact:settled&&allowContact?"+12025550120":null}});
  }
  if(path==="/api/founder-signin")return r.fulfill({json:{signedIn:true,provider:"telegram"}});
  if(path==="/api/operations-access")return r.fulfill({json:{memberId:"synthetic-reviewer",roles:["trust_safety"],eligible:true}});
  if(path==="/api/founder-workspace")return r.fulfill({json:{agents:[],founderId:"fixture-founder",canIssue:false}});
  if(path==="/api/media-moderation")return r.fulfill({json:{items:[{id:"media-fixture",type:"photo",createdAt:"2026-01-01",readyForReview:false,ownerEligible:true}],playbackEnabled:false,nextCursor:null}});
  if(path==="/api/report-review")return r.fulfill({json:{items:[]}});
  return r.fulfill({status:404,json:{error:"No fixture"}});
 });
 const page=await context.newPage();
 await page.goto(origin+"/app");
 await page.getByRole("heading",{name:"Sign-in check incomplete"}).waitFor();
 email="signedin";member="expired";
 await page.getByRole("button",{name:"Try again",exact:true}).click();
 await page.getByRole("link",{name:"Sign in again"}).waitFor();
 member="available";
 await page.goto(origin+"/app");
 await page.getByRole("navigation",{name:"Your account tools"}).waitFor();
 await page.getByRole("navigation",{name:"Member space"}).getByRole("button",{name:"Discover"}).click();
 const panel=page.getByRole("heading",{name:"Discover",exact:true}).locator("..");
 const advanceSearch=async()=>{await page.getByRole("button",{name:"Continue",exact:true}).click();await page.getByRole("button",{name:"Continue",exact:true}).click();};
 await advanceSearch();
 await panel.getByText("A search uses 5 free credits only if it finds matches. No payment is due when you search.",{exact:false}).waitFor();
 assert.equal(await panel.getByText("Connection fee at launch:",{exact:false}).count(),0);
 await page.getByRole("button",{name:"Find compatible people"}).click();
 await page.getByText("No matching profiles yet",{exact:true}).waitFor();
 assert.equal(await panel.evaluate(e=>getComputedStyle(e).animationName),"none");
 await page.emulateMedia({reducedMotion:"no-preference"});
 assert.equal(await panel.evaluate(e=>getComputedStyle(e).animationName),"emorva-enter");
 search="error";
 await page.getByRole("button",{name:"Edit search preferences"}).click();
 await advanceSearch();
 await page.getByRole("button",{name:"Find compatible people"}).click();
 await page.getByText("We couldn’t confirm this search.",{exact:true}).waitFor();
 assert.equal(submits,2,"Search must not be retried automatically.");
 await page.getByRole("button",{name:"Edit search preferences"}).click();
 await advanceSearch();
 await context.setOffline(true);
 await page.getByText("You’re offline.",{exact:false}).waitFor();
 assert.equal(await page.getByRole("button",{name:"Find compatible people"}).isEnabled(),false);
 await context.setOffline(false);
 search="person";
 await page.getByRole("button",{name:"Find compatible people"}).click();
 await page.getByRole("button",{name:"Report profile",exact:true}).click();
 const select=page.getByLabel("Why are you reporting this profile?");
 await select.selectOption("unsafe_behavior");
 await page.getByRole("button",{name:"Send report",exact:true}).click();
 await page.getByText("Report received.",{exact:true}).waitFor();
 assert.equal(reports,1);
 await page.getByRole("button",{name:"Block account",exact:true}).click();
 await page.getByRole("button",{name:"Confirm block",exact:true}).click();
 await page.getByText("Account blocked. No notice was sent.",{exact:true}).waitFor();
 assert.equal(await page.getByRole("heading",{name:/Example Profile/}).count(),0);
 await page.getByRole("navigation",{name:"Member space"}).getByRole("button",{name:"Home",exact:true}).click();
 await page.getByRole("navigation",{name:"Your account tools"}).getByRole("button",{name:"Profile",exact:true}).click();
 await page.getByRole("navigation",{name:"Profile sections"}).getByRole("button",{name:"Account",exact:true}).click();
 await page.getByRole("button",{name:"Privacy and blocked accounts",exact:false}).click();
 await page.getByText("Blocked accounts (1)",{exact:true}).click();
 await page.getByRole("button",{name:"Unblock account",exact:true}).click();
 await page.getByRole("button",{name:"Confirm unblock",exact:true}).click();
 await page.getByText("Account unblocked. Old requests and contact permissions stay closed.",{exact:true}).waitFor();
 await page.getByRole("navigation",{name:"Member space"}).getByRole("button",{name:"Requests"}).click();
 await page.getByLabel("Choose a request").selectOption("expired");
 await page.getByText("Received · Expired",{exact:true}).waitFor();
 assert.equal(await page.getByRole("button",{name:"Accept interest",exact:true}).count(),0);
 await page.getByLabel("Choose a request").selectOption(connectionId);
 await page.getByText("Paid connections aren’t open yet.",{exact:false}).waitFor();
 assert.equal(await page.getByRole("button",{name:"Review connection fee",exact:true}).count(),0);
 checkoutAvailable=true;
 await page.reload();
 await page.getByRole("button",{name:"Review connection fee",exact:true}).click();
 const confirm=page.getByRole("button",{name:"Confirm and spend 500 credits",exact:true});
 await confirm.waitFor();
 assert.equal(confirmed,0,"Reviewing the fee cannot charge");
 await confirm.click();
 await page.getByText("Website credits charged",{exact:true}).waitFor();
 assert.equal(confirmed,1,"The checkout must recover the receipt without submitting another debit");
 assert.equal(await page.getByRole("link",{name:"+12025550120"}).count(),0);
 await page.getByRole("button",{name:"Approve phone sharing",exact:true}).click();
 await page.getByRole("link",{name:"+12025550120"}).waitFor();
 await page.getByRole("button",{name:"Withdraw phone sharing",exact:true}).click();
 await page.getByRole("button",{name:"Approve phone sharing",exact:true}).waitFor();
 assert.equal(await page.getByRole("link",{name:"+12025550120"}).count(),0);
 await page.goto(origin+"/founder#founder-agents");
 await page.getByText("No applications yet",{exact:true}).waitFor();
 await page.goto(origin+"/operations");
 await page.getByText("No open safety reports",{exact:true}).waitFor();
 await page.getByRole("navigation",{name:"Staff queues"}).getByRole("link",{name:"Media",exact:true}).click();
 await page.getByRole("button",{name:"Review item",exact:true}).click();
 await page.getByText("Preview is unavailable.",{exact:false}).waitFor();
 assert.equal(await page.getByRole("button",{name:"Approve privately"}).count(),0);
 assert.equal(await page.getByRole("button",{name:"Reject file"}).isEnabled(),false);
 email="error";
 await page.goto(origin+"/sign-in/email");
 await page.getByText("Couldn’t check email access.",{exact:true}).waitFor();
 email="ready";
 await page.getByRole("button",{name:"Try again",exact:true}).click();
 await page.getByRole("button",{name:"Continue",exact:true}).waitFor();
 console.log("Account, reporting and checkout states passed: auth retry, expired session and request, search empty/error, offline, receipt recovery, separate contact consent, founder empty, email retry, and reduced motion.");
}finally{await browser.close();}
