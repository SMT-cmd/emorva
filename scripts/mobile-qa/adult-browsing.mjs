// Exercise public browsing only. No production URLs or server requests are needed.
import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
const playwright=process.env.PLAYWRIGHT_ENTRY?pathToFileURL(process.env.PLAYWRIGHT_ENTRY):"playwright";
const {chromium}=await import(playwright);
const origin=new URL(process.env.QA_BASE_URL||"http://127.0.0.1:4264");
assert.ok(["127.0.0.1","localhost"].includes(origin.hostname),"Run against a local build");
const target=new URL("/discover?group=adult",origin).href;
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE,args:["--no-sandbox"]});

try{
 for(const width of [320,375,390,768,1024,1440]){
  const context=await browser.newContext({viewport:{width,height:820},reducedMotion:"reduce",serviceWorkers:"block"});
  const writes=[];
  await context.route("https://**/*",route=>route.abort());
  await context.route("**/api/**",route=>{writes.push(route.request().method()+" "+route.request().url());return route.abort();});
  const page=await context.newPage();
  await page.goto(target);
  const age=page.getByRole("textbox",{name:"Age (in years)"});
  const checkbox=page.getByRole("checkbox",{name:"I confirm I’m 18 or older."});
  const submit=page.getByRole("button",{name:"Continue browsing"});
  const mobile=width<768;
  const heading=mobile?page.locator(".app-info-main [tabindex=\"-1\"]"):page.locator(".catalog-heading h2");
  const cards=mobile?page.getByRole("navigation",{name:"Connection options"}).getByRole("link"):page.locator(".intent-row");
  await age.waitFor();
  assert.equal(await cards.count(),0);
  assert.equal(await age.getAttribute("inputmode"),"numeric");
  assert.match(await page.locator("#adult-browsing-scope").innerText(),/does not verify your age or enable member search, matching, payments or media sharing/);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
  for(const control of [age,page.locator(".adult-browsing-confirmation"),submit]){
   const box=await control.boundingBox();
   assert.ok(box&&box.height>=44&&box.width>=44);
  }
  for(const invalid of ["","17","100","18.5","1e2","-18","18 years"]){
   await age.fill(invalid);
   await submit.click();
   await page.getByRole("alert").filter({hasText:"Enter an age from 18 to 99"}).waitFor();
   assert.equal(await cards.count(),0);
   assert.equal(await age.evaluate(node=>node===document.activeElement),true);
  }
  await age.fill(width===1440?"99":"18");
  await age.press("Tab");
  assert.equal(await checkbox.evaluate(node=>node===document.activeElement),true);
  await checkbox.press("Tab");
  await submit.press("Enter");
  await page.getByRole("alert").filter({hasText:"Check the box"}).waitFor();
  assert.equal(await checkbox.evaluate(node=>node===document.activeElement),true);
  await checkbox.press("Space");
  await checkbox.press("Tab");
  await submit.press("Enter");
  await cards.first().waitFor();
  assert.equal(await heading.evaluate(node=>node===document.activeElement),true);
  assert.equal(await age.count(),0);
  assert.deepEqual(await page.evaluate(()=>Object.entries(sessionStorage).filter(([key])=>key.includes("adult"))),[["emorva-adult-browsing","yes"]]);
  assert.deepEqual(await page.evaluate(()=>Object.entries(localStorage).filter(([key])=>key.includes("adult"))),[]);
  await page.reload();
  await cards.first().waitFor();
  assert.equal(await age.count(),0);
  await cards.first().click();
  const offer=page.locator(mobile?".app-info-topic":".intent-explainer");
  const access=offer.getByRole("link",{name:mobile?"Open Discover":"Sign up or sign in"});
  await access.waitFor();
  if(mobile)assert.match(await access.getAttribute("href"),/^\/app\?view=discover&intent=/);
  else assert.equal(await access.getAttribute("href"),"/sign-in/email");
  assert.match(await offer.innerText(),/exact fee before confirming/);
  assert.equal(await offer.getByText("Connection fee at launch").count(),0);
  assert.deepEqual(writes,[]);
  await context.close();
  console.log(`${width}px: age validation, checkbox confirmation, focus, session privacy and touch targets passed`);
 }
 const c=await browser.newContext({serviceWorkers:"block"});
 await c.route("https://**/*",route=>route.abort());
 const page=await c.newPage();
 await page.goto(target);
 await page.getByRole("textbox",{name:"Age (in years)"}).waitFor();
 await page.getByRole("link",{name:/dating & romance/i}).first().click();
 await page.locator(".intent-row").first().waitFor();
 assert.equal(await page.getByRole("textbox",{name:"Age (in years)"}).count(),0);
 await c.close();
}finally{await browser.close();}
