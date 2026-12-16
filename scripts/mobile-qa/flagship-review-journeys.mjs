import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
import {mkdir} from "node:fs/promises";
const origin=process.env.EMORVA_QA_URL||"http://127.0.0.1:4187";
assert.match(origin,/^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/);
const {chromium,webkit}=process.env.PLAYWRIGHT_ENTRY?await import(pathToFileURL(process.env.PLAYWRIGHT_ENTRY).href):await import("playwright");
const engine=process.env.EMORVA_QA_ENGINE||"chromium";
const browser=await (engine==="webkit"?webkit:chromium).launch(engine==="chromium"?{executablePath:process.env.CHROMIUM_PATH||"/usr/bin/chromium",args:["--no-sandbox"]}:{});
const out=process.env.EMORVA_QA_ARTIFACTS;if(out)await mkdir(out,{recursive:true});
try{
 for(const width of [320,375,390,768,1024,1440]){
  const c=await browser.newContext({viewport:{width,height:width===320?568:844},hasTouch:width<768,reducedMotion:"reduce",serviceWorkers:"block"});
  const paid=width>=768;
  const writes=[];let fulfilled=false,restored=false,release;
  let hold=new Promise(resolve=>{release=resolve;});
  const item={id:"fixture-topup",units:2000,memberName:"Ada Example",createdAt:"2026-12-12 09:00:00",state:"requested",receiptId:null};
  const charge={connectionId:"fixture-connection",spendId:"fixture-charge",units:12,chargedAt:"2026-12-12 09:00:00"};
  const wallet=()=>({application:{state:"approved",name:"Fixture agent"},currentAgent:{stock:0,directIssue:true},selected:null,agents:[],balance:0,requests:[],queue:fulfilled?[]:[item],canTopUp:false,canFulfil:true});
  await c.route("https://**/*",r=>r.abort());
  await c.route(origin+"/api/**",async r=>{
   const path=new URL(r.request().url()).pathname,write=r.request().method()==="POST",ok=json=>r.fulfill({json});
   if(path==="/api/credits"){
    if(!write){
     const search=new URL(r.request().url()).searchParams.get("q");
     return ok(search&&search!=="Ada"?{...wallet(),queue:[]}:wallet());
    }
    const payload=r.request().postDataJSON();writes.push(payload);
    assert.deepEqual(payload,{action:"fulfil",requestId:item.id,mode:paid?"paid":"founder_issue",...(paid?{reference:"PAY-123"}:{}),reviewed:true});
    await hold;fulfilled=true;return ok({...wallet(),request:{...item,state:"fulfilled",receiptId:"fixture-receipt"}});
   }
   if(path==="/api/operations-access")return ok({memberId:"fixture-staff",eligible:true,roles:["finance"]});
   if(path==="/api/finance-operations"){
    if(!write)return ok({charges:restored?[]:[charge],exceptions:[],reversalsEnabled:true});
    const payload=r.request().postDataJSON();writes.push(payload);
    assert.deepEqual(payload,{spendId:charge.spendId,caseRef:"CASE-12345",reason:"service_unavailable",reviewed:true});
    await hold;restored=true;return ok({state:"credits_restored",reversal:{id:"fixture-reversal",units:12},replayed:false});
   }
   return r.fulfill({status:404,json:{error:"Fixture unavailable"}});
  });
  const p=await c.newPage();
  const fits=async(dialog)=>{assert.equal(await dialog.evaluate(el=>el.matches(":modal")),true);assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));const b=await dialog.boundingBox();assert.ok(b&&b.x>=-1&&b.y>=-1&&b.x+b.width<=width+1);};
  try{
   await p.goto(origin+"/app/credits#agent-workspace");
   const open=p.getByRole("button",{name:"Review top-up",exact:true});
   const review=p.getByRole("dialog",{name:"Confirm top-up",exact:true});
   await p.getByRole("searchbox",{name:"Search top-ups"}).fill("Ada");
   await p.getByRole("status").filter({hasText:"1 matching requests"}).waitFor();
   await open.click();await review.waitFor();await fits(review);
   assert.equal(await review.getByRole("button",{name:"Confirm fulfilment"}).count(),0);
   await p.keyboard.press("Escape");await review.waitFor({state:"detached"});assert.equal(writes.length,0);
   await open.click();await review.getByRole("button",{name:"Continue to confirmation"}).click();
   if(paid){await review.getByLabel("This request was paid outside Emorva.").check();await review.getByLabel("Payment or receipt reference").fill("PAY-123");}
   else assert.equal(await review.getByLabel("Payment or receipt reference").count(),0);
   const confirm=review.getByRole("button",{name:"Confirm fulfilment"});
   assert.equal(await confirm.isEnabled(),false);
   await review.getByRole("checkbox",{name:/I confirm the member/}).check();assert.equal(writes.length,0);await fits(review);
   if(out&&width===390)await p.screenshot({path:out+"/"+engine+"-member-funding-review.png",animations:"disabled"});
   await confirm.click();await p.getByRole("dialog",{name:"Submitting…"}).waitFor();assert.equal(await p.getByRole("dialog",{name:"Top-up fulfilled."}).count(),0);
   release();const done=p.getByRole("dialog",{name:"Top-up fulfilled."});await done.waitFor();await done.getByRole("button",{name:"Done"}).click();await done.waitFor({state:"detached"});assert.equal(writes.length,1);
   await p.goto(origin+"/operations#finance-queue");
   const finance=p.getByRole("dialog",{name:"Review credit restore",exact:true}),openFinance=p.getByRole("button",{name:"Review credit restore",exact:true});
   await openFinance.click();await finance.getByRole("button",{name:"Continue",exact:true}).click();
   await finance.getByLabel("Internal support case reference").fill("CASE-12345");
   await finance.getByLabel("Decision reason").selectOption("service_unavailable");
   await finance.getByRole("button",{name:"Review decision"}).click();
   const final=finance.getByRole("button",{name:"Confirm credit restore",exact:true});
   assert.equal(await final.isEnabled(),false);await finance.getByRole("checkbox").check();await fits(finance);assert.equal(writes.length,1);
   if(out&&width===390)await p.screenshot({path:out+"/"+engine+"-finance-review.png",animations:"disabled"});
   hold=new Promise(resolve=>{release=resolve;});await final.click();
   await p.getByRole("dialog",{name:"Recording credit restore…"}).waitFor();
   assert.equal(await p.getByRole("dialog",{name:"Credit restoration recorded"}).count(),0);
   release();const receipt=p.getByRole("dialog",{name:"Credit restoration recorded"});await receipt.waitFor();await receipt.getByRole("button",{name:"Done"}).click();await receipt.waitFor({state:"detached"});
   assert.equal(writes.length,2);console.log(engine+" "+width+"px: two-step member funding and three-step Finance review, no premature write, modal confirmation only after receipt");
  }finally{release?.();await c.close();}
 }
}finally{await browser.close();}
