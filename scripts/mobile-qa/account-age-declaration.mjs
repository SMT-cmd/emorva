// This smoke test uses only local browser fixtures, no sign-in or live writes.
import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
const playwright=process.env.PLAYWRIGHT_ENTRY?pathToFileURL(process.env.PLAYWRIGHT_ENTRY):"playwright";
const {chromium}=await import(playwright);
const origin=new URL(process.env.QA_BASE_URL||"http://127.0.0.1:4279");
assert.ok(["127.0.0.1","localhost"].includes(origin.hostname),"Run this smoke test locally");
const target=new URL("/app?view=profile&section=age",origin).href;
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE,args:["--no-sandbox"]});
try{
 for(const width of [320,375,390,768,1024,1440]){
  const context=await browser.newContext({viewport:{width,height:820},reducedMotion:"reduce",serviceWorkers:"block"});
  await context.route("https://**/*",route=>route.abort());
  let recorded=false;
  let failCheck=width===375;
  const ambiguousSave=width===390;
  const providerEnabled=width>=768;
  const writes=[];
  await context.route("**/api/**",async route=>{
   const request=route.request(),path=new URL(request.url()).pathname,method=request.method();
   if(method!=="GET")writes.push({path,data:request.postDataJSON()});
   if(path==="/api/email-signin")return route.fulfill({json:{enabled:true,signedIn:true}});
   if(path==="/api/telegram-web-signin")return route.fulfill({json:{enabled:false,signedIn:false}});
   if(path==="/api/me")return route.fulfill({json:{status:"active",ageAssurance:"unverified",profile:null,intents:[],wallets:[]}});
   if(path==="/api/age-assurance")return route.fulfill({json:{enabled:providerEnabled,state:"unverified"}});
   if(path==="/api/age-declaration"){
    if(method==="POST"){
     recorded=true;
     await new Promise(resolve=>setTimeout(resolve,350));
     return ambiguousSave?route.fulfill({status:503,json:{error:"Fixture lost confirmation."}}):route.fulfill({json:{recorded:true}});
    }
    await new Promise(resolve=>setTimeout(resolve,150));
    return failCheck?route.fulfill({status:503,json:{error:"Fixture unavailable."}}):route.fulfill({json:{recorded}});
   }
   return route.fulfill({status:404,json:{}});
  });
  const page=await context.newPage();
  await page.goto(target);
  const declaration=page.getByRole("region",{name:"Age declaration"});
  const age=declaration.getByRole("textbox",{name:"Age (in years)"});
  const checkbox=declaration.getByRole("checkbox",{name:"I confirm I’m 18 or older."});
  const submit=declaration.getByRole("button",{name:"Save declaration",exact:true});
  const check=declaration.getByRole("button",{name:"Check declaration"});
  const result=declaration.getByRole("status").filter({hasText:"Declaration recorded"});
  if(failCheck){
   await declaration.getByRole("alert").filter({hasText:"Couldn’t check your declaration."}).waitFor();
   failCheck=false;
   await check.click();
  }
  await age.waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
  for(const control of [age,declaration.locator(".account-age-confirmation"),submit]){
   const box=await control.boundingBox();
   assert.ok(box&&box.height>=44&&box.width>=44);
  }
  const provider=page.getByRole("region",{name:"Age verification"});
  if(providerEnabled)await provider.getByRole("button",{name:"Start age verification"}).waitFor();
  else assert.equal(await provider.count(),0);
  await age.fill("17");
  await submit.click();
  await declaration.getByRole("alert").filter({hasText:"Enter an age from 18 to 99"}).waitFor();
  assert.equal(await age.evaluate(node=>node===document.activeElement),true);
  const allowedAge=width===1440?99:18;
  await age.fill(String(allowedAge));
  await submit.click();
  await declaration.getByRole("alert").filter({hasText:"Check the box"}).waitFor();
  assert.equal(await checkbox.evaluate(node=>node===document.activeElement),true);
  await checkbox.press("Space");
  if(width===320){
   await context.setOffline(true);
   await declaration.getByRole("status").filter({hasText:"You’re offline."}).waitFor();
   assert.equal(await submit.isDisabled(),true);
   await context.setOffline(false);
  }
  assert.deepEqual(writes,[]);
  await checkbox.press("Tab");
  await submit.press("Enter");
  await declaration.getByRole("button",{name:"Saving…"}).waitFor();
  await declaration.locator("form").dispatchEvent("submit");
  if(ambiguousSave){
   await declaration.getByRole("alert").filter({hasText:"We couldn’t confirm your declaration was saved."}).waitFor();
   await check.click();
  }
  await result.waitFor();
  assert.match(await result.innerText(),/hasn’t been independently verified/);
  assert.equal(await declaration.evaluate(node=>node.contains(document.activeElement)),true);
  assert.deepEqual(writes,[{path:"/api/age-declaration",data:{age:allowedAge,confirmed:true}}]);
  assert.equal(await age.count(),0);
  await page.getByText("Age verification needed",{exact:true}).waitFor();
  if(providerEnabled)await provider.getByRole("button",{name:"Start age verification"}).waitFor();
  await page.reload();
  await result.waitFor();
  assert.equal(writes.length,1);
  await context.close();
  console.log(`${width}px: declaration validation, independent provider, one-time save and reload passed`);
 }
}finally{await browser.close();}
