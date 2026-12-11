import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
const origin=process.env.EMORVA_QA_URL||"http://127.0.0.1:4187";
assert.match(origin,/^http:\/\/(?:localhost|127\.0\.0\.1):\d+$/);
const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY?pathToFileURL(process.env.PLAYWRIGHT_ENTRY).href:"playwright-core");
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||"/usr/bin/chromium",args:["--no-sandbox"]});
const topic="privacy_deletion";
const id="8d03145d-3646-47e0-9ebb-156d0e10fc3a";

try{
 for(const width of [320,390,1440]){
  const ctx=await browser.newContext({viewport:{width,height:820},reducedMotion:"reduce",serviceWorkers:"block"});
  await ctx.route("https://**/*",r=>r.abort());
  let item,closeCalls=0,intakeOpen=true;
  await ctx.route(origin+"/api/**",r=>{
   const req=r.request(),path=new URL(req.url()).pathname;
   const send=json=>r.fulfill({json});
   if(path==="/api/email-signin")return send({enabled:true,signedIn:true});
   if(path==="/api/telegram-web-signin")return send({enabled:false,signedIn:false});
   if(path==="/api/me")return send({status:"active",ageAssurance:"unverified",profile:null,intents:[],wallets:[]});
   if(path==="/api/age-assurance"||path==="/api/age-declaration")return send({enabled:false});
   if(path==="/api/operations-access")return send({roles:["trust_safety"],eligible:true,memberId:"synthetic-reviewer"});
   if(path==="/api/member-support"){
    if(req.method()==="GET")return send({enabled:true,intakeOpen,items:item?[item]:[]});
    assert.deepEqual(req.postDataJSON(),{kind:topic});
    item={id,kind:topic,state:"open",createdAt:"2026-12-11 00:00:00",closedAt:null,outcome:null};
    return send({item});
   }
   if(path==="/api/support-review"){
    if(req.method()==="GET")return send({items:item?.state==="open"?[{...item,memberId:"synthetic-member"}]:[]});
    assert.deepEqual(req.postDataJSON(),{id,handled:true,outcome:"deletion_referred"});
    closeCalls++;
    item={...item,state:"closed",outcome:"deletion_referred",closedAt:"2026-12-11 00:05:00"};
    return send({closed:true});
   }
   return r.fulfill({status:404,json:{error:"No fixture"}});
  });
  const page=await ctx.newPage();
  await page.goto(origin+"/app?view=profile&section=account");
  await page.getByText("Help and privacy requests",{exact:true}).click();
  await page.getByLabel("What do you need help with?").selectOption(topic);
  await page.getByRole("button",{name:"Send request",exact:true}).click();
  await page.getByText("Request received. Its status will appear here.").waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
  await page.goto(origin+"/operations");
  await page.getByRole("navigation",{name:"Staff queues"}).getByRole("link",{name:"Help desk",exact:true}).click();
  const queue=page.getByRole("region",{name:"Help and privacy queue"});
  await queue.getByText("synthetic-member",{exact:false}).waitFor();
  await queue.getByLabel("Outcome shown to the member").selectOption("deletion_referred");
  await queue.getByRole("checkbox",{name:"I followed the approved support process and checked this outcome."}).check();
  await queue.getByRole("button",{name:"Close request",exact:true}).click();
  await queue.getByText("Request closed. The member can see the outcome in their account.",{exact:true}).waitFor();
  assert.equal(closeCalls,1);
  await page.goto(origin+"/app?view=profile&section=account");
  await page.getByText("Help and privacy requests",{exact:true}).click();
  await page.getByText("Support forwarded your request for separate deletion review. Closing this ticket did not delete your account or data.",{exact:true}).waitFor();
  assert.equal(await page.getByText("synthetic-member",{exact:false}).count(),0);
  intakeOpen=false;
  await page.getByRole("button",{name:"Refresh requests",exact:true}).click();
  await page.getByText("New support requests are temporarily unavailable.",{exact:true}).waitFor();
  assert.equal(await page.getByRole("button",{name:"Send request",exact:true}).count(),0);
  assert.equal(await page.getByText("Support forwarded your request for separate deletion review.",{exact:false}).count(),1);
  await ctx.close();
  console.log(width+"px support intake, staff resolution and member outcome passed.");
 }
}finally{await browser.close();}
