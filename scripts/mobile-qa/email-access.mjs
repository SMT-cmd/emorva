import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
const origin=process.env.EMORVA_QA_URL||"http://127.0.0.1:4187";
assert.match(origin,/^http:\/\/(?:localhost|127\.0\.0\.1):\d+$/);
const {chromium}=process.env.PLAYWRIGHT_ENTRY?await import(pathToFileURL(process.env.PLAYWRIGHT_ENTRY).href):await import("playwright-core");
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||"/usr/bin/chromium",args:["--no-sandbox"]});
const widths=[320,375,390,768,1024,1440];
try{
 const context=await browser.newContext({viewport:{width:320,height:760},hasTouch:true,reducedMotion:"reduce",serviceWorkers:"block"});
 await context.route("https://**/*",r=>r.abort());
 let fail=true,wrongResetCode=true,submits=[],loginPayload,firstLogin=true;
 await context.route(origin+"/api/email-signin",route=>{
  if(route.request().method()==="GET")return route.fulfill({json:{enabled:true,signedIn:false,signupEnabled:true}});
  const {action}=route.request().postDataJSON();submits.push(action);
  if(action==="login"){loginPayload=route.request().postDataJSON();if(firstLogin){firstLogin=false;return route.fulfill({status:503,json:{error:"Email sign-in is temporarily unavailable. Please try again shortly."}});}return route.fulfill({status:401,json:{error:"Check your email and password."}});}
  if(action==="signup"&&fail)return route.fulfill({status:503,json:{error:"We couldn’t send a code. Try again."}});
  if(action==="signup"||action==="recover")return route.fulfill({json:{checkEmail:true}});
  if(action==="reset"&&wrongResetCode){
   wrongResetCode=false;return route.fulfill({status:401,json:{error:"This email code is invalid or expired."}});
  }
  if(action==="reset")return route.fulfill({json:{passwordUpdated:true}});
  throw Error("Unexpected email action in test");
 });
 const page=await context.newPage();
 await page.goto(origin+"/sign-in/email?next=founder");
 const begin=page.getByRole("button",{name:"Continue",exact:true});
 const signIn=page.getByRole("button",{name:"Sign in with email",exact:true});
 await begin.waitFor();
 assert.equal(await page.getByRole("link",{name:"Emorva home"}).locator("img").getAttribute("src"),"/assets/emorva-mark.png");
 for(const width of widths){
  await page.setViewportSize({width,height:760});
  const layout=await begin.evaluate(el=>({
   width:document.documentElement.scrollWidth,viewport:innerWidth,submit:el.clientHeight,
   actions:[...document.querySelectorAll(".email-actions button,.email-forgot,.email-alt a")].map(el=>({height:el.clientHeight,background:getComputedStyle(el).backgroundColor}))
  }));
  assert.ok(layout.width<=layout.viewport,"no horizontal clipping at "+width);
  assert.ok(layout.submit>=44&&layout.actions.every(el=>el.height>=44&&el.background!=="rgb(239, 239, 239)"),"touch targets and themed controls at "+width);
 }
 await page.setViewportSize({width:390,height:760});
 const email=page.getByLabel("Email address",{exact:true});
 await page.getByText("Step 1 of 2",{exact:true}).waitFor();
 assert.equal(await page.getByLabel("Password",{exact:true}).count(),0);
 await email.fill("not-an-email");
 await begin.click();
 assert.equal(await page.getByLabel("Password",{exact:true}).count(),0);
 await email.fill("fixture@example.invalid");
 await begin.click();
 await page.getByText("Step 2 of 2",{exact:true}).waitFor();
 assert.equal(await page.locator(":focus").getAttribute("id"),"email-title");
 assert.equal(await page.getByLabel("Email address",{exact:true}).count(),0);
 assert.equal(await page.getByText("fixture@example.invalid",{exact:true}).count(),1);
 assert.deepEqual(submits,[]);
 for(const width of [...widths,1836]){
  await page.setViewportSize({width,height:width===1836?1027:width===320?540:760});
  const layout=await signIn.evaluate(el=>{
   const dock=document.querySelector(".em-dock"),bounds=dock.getBoundingClientRect(),button=el.getBoundingClientRect();
   const links=[...dock.querySelectorAll(":scope > :is(a,button)")].map(a=>a.getBoundingClientRect());
   return {width:document.documentElement.scrollWidth,viewport:document.documentElement.clientWidth,height:el.clientHeight,left:bounds.left,right:bounds.right,footerEnd:bounds.bottom+scrollY,documentEnd:document.scrollingElement.scrollHeight,uncovered:button.bottom<=bounds.top,links:links.map(a=>({width:a.width,height:a.height,top:a.top}))};
  });
  assert.ok(layout.width<=layout.viewport&&layout.height>=44,"password step fits at "+width);
  assert.ok(layout.left>=0&&layout.right<=layout.viewport+1&&layout.uncovered,"dock fits viewport without covering actions at "+width);
  assert.ok(layout.links.length===4&&layout.links.every(a=>a.width>=44&&a.height>=44&&a.top===layout.links[0].top),"four aligned footer controls at "+width);
 }
 assert.equal(await page.getByRole("link",{name:"Back to app",exact:true}).locator("svg path").count(),1);
 assert.equal(await page.locator(".email-fields").evaluate(el=>getComputedStyle(el).animationName),"none");
 assert.equal(await page.locator(".member-app.email-access").evaluate(el=>getComputedStyle(el,"::before").animationName),"none");
 await page.setViewportSize({width:390,height:760});
 await page.getByLabel("Password",{exact:true}).fill("synthetic-only-password");
 await page.getByRole("button",{name:"Show password",exact:true}).click();
 assert.equal(await page.locator("#email-password").getAttribute("type"),"text");
 await page.getByRole("button",{name:"Hide password",exact:true}).click();
 assert.equal(await page.locator("#email-password").getAttribute("type"),"password");
 await signIn.click();
 await page.getByRole("alert").getByText("Email sign-in is temporarily unavailable. Wait a moment and try again.",{exact:true}).waitFor();
 assert.equal(await page.getByLabel("Password",{exact:true}).inputValue(),"synthetic-only-password");
 assert.deepEqual(submits,["login"],"provider error does not retry a password on its own");
 await signIn.click();
 await page.getByRole("alert").getByText("Check your email and password.",{exact:true}).waitFor();
 assert.deepEqual(loginPayload,{action:"login",email:"fixture@example.invalid",password:"synthetic-only-password",code:"",publicAgentConsent:false,recruitmentConsent:false,updates:false});
 await page.getByRole("button",{name:"Change email",exact:true}).click();
 assert.equal(await email.inputValue(),"fixture@example.invalid");
 assert.equal(await page.getByLabel("Password",{exact:true}).count(),0);
 await begin.click();
 assert.equal(await page.getByLabel("Password",{exact:true}).inputValue(),"");
 await page.getByRole("button",{name:"Change email",exact:true}).click();
 await page.getByRole("button",{name:"Create an account",exact:true}).press("Enter");
 await page.getByRole("heading",{name:"Create your account",exact:true}).waitFor();
 await page.getByText("Step 1 of 3",{exact:true}).waitFor();
 assert.equal(await page.locator(":focus").getAttribute("id"),"email-title");
 assert.equal(await page.getByLabel("Email address",{exact:true}).inputValue(),"fixture@example.invalid");
 assert.equal(await page.locator("#email-password").count(),0);
 await begin.click();
 await page.getByText("Step 2 of 3",{exact:true}).waitFor();
 assert.equal(await page.locator("#email-password").inputValue(),"");
 assert.deepEqual(submits,["login","login"]);
 const create=page.getByRole("button",{name:"Create an account",exact:true});
 await page.getByLabel("New password",{exact:true}).fill("synthetic-only-password");
 await create.click();
 await page.getByRole("alert").getByText("We couldn’t send a code. Try again.",{exact:true}).waitFor();
 assert.equal(await page.getByLabel("Six-digit code").count(),0);
 fail=false;await create.click();
 await page.getByRole("heading",{name:"Confirm your email",exact:true}).waitFor();
 await page.getByText("Step 3 of 3",{exact:true}).waitFor();
 assert.equal(await page.getByLabel("Six-digit code").getAttribute("autocomplete"),"one-time-code");
 await page.getByRole("button",{name:"Back to sign in",exact:true}).click();
 await begin.click();
 await page.getByRole("button",{name:"Forgot password?",exact:true}).click();
 await page.getByRole("button",{name:"Send reset code",exact:true}).click();
 await page.getByRole("heading",{name:"Enter your reset code",exact:true}).waitFor();
 await page.getByLabel("Six-digit code").fill("123456");
 assert.equal(await page.getByLabel("New password",{exact:true}).count(),0);
 await begin.click();
 await page.getByRole("heading",{name:"Choose a new password",exact:true}).waitFor();
 await page.getByLabel("New password",{exact:true}).fill("another-synthetic-password");
 await page.getByRole("button",{name:"Update password",exact:true}).click();
 await page.getByRole("alert").getByText("This reset code is invalid or expired. Check the latest email or request a new code.",{exact:true}).waitFor();
 assert.equal(await page.getByRole("button",{name:"Request a new code",exact:true}).count(),1);
 assert.equal(await page.locator(":focus").getAttribute("autocomplete"),"one-time-code");
 await page.getByLabel("Six-digit code").fill("654321");
 await begin.click();
 await page.getByLabel("New password",{exact:true}).fill("another-synthetic-password");
 await page.getByRole("button",{name:"Update password",exact:true}).click();
 await page.getByRole("dialog",{name:"Password updated. Sign in with your new password."}).getByRole("button",{name:"Done"}).click();
 assert.deepEqual(submits,["login","login","signup","signup","recover","reset","reset"]);
 await page.goto(origin+"/sign-in/telegram");
 await page.getByText("Open a fresh sign-in link from the Emorva Mini App.",{exact:true}).waitFor();
 assert.equal(await page.getByRole("link",{name:"Restart Telegram sign-in"}).getAttribute("href"),"https://t.me/EmorvaBot?start=signin");
 assert.equal(await page.getByRole("link",{name:"Emorva home"}).locator("img").getAttribute("src"),"/assets/emorva-mark.png");
 assert.equal(await page.getByLabel("Code shown in your Mini App").count(),0);
 const handoff="a".repeat(64),pin="b".repeat(8);
 let redemption;
 let wrongTelegramCode=true;
 await context.route(origin+"/api/telegram-web-signin",route=>{
  redemption=route.request().postDataJSON();
  if(wrongTelegramCode){
   wrongTelegramCode=false;return route.fulfill({status:401,json:{error:"This link is invalid or expired. Open a fresh link in Telegram."}});
  }
  return route.fulfill({json:{signedIn:true,workspace:"member"}});
 });
 await page.goto(origin+"/sign-in/telegram?fresh=1#"+handoff);
 await page.getByLabel("Code shown in your Mini App").fill(pin);
 assert.equal(new URL(page.url()).hash,"");
 await page.getByRole("button",{name:"Sign in",exact:true}).click();
 await page.getByRole("alert").getByText(/This code or link couldn’t be verified/).waitFor();
 assert.equal(await page.getByRole("link",{name:"Get a fresh Telegram link"}).getAttribute("href"),"https://t.me/EmorvaBot?start=signin");
 assert.deepEqual(redemption,{action:"redeem",code:handoff,pin});
 await page.getByLabel("Code shown in your Mini App").fill("c".repeat(8));
 await page.getByRole("button",{name:"Sign in",exact:true}).click();
 await page.waitForURL(origin+"/app");
 console.log("Email access passed at "+widths.join(", ")+": local email step, password submit, Back, preserved email, reduced motion, signup confirmation and recovery.");
}finally{await browser.close();}
