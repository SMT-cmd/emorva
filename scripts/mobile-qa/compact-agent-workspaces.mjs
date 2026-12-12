import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
const origin=process.env.EMORVA_QA_URL||"http://127.0.0.1:4187";
assert.match(origin,/^http:\/\/(?:localhost|127\.0\.0\.1):\d+$/);
const {chromium}=process.env.PLAYWRIGHT_ENTRY?await import(pathToFileURL(process.env.PLAYWRIGHT_ENTRY).href):await import("playwright-core");
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||"/usr/bin/chromium",args:["--no-sandbox"]});
try{
const c=await browser.newContext({viewport:{width:320,height:720},hasTouch:true,serviceWorkers:"block"});
await c.route("https://**/*",r=>r.abort());
const apiWrites=[];
const queue=Array.from({length:9},(_,i)=>({id:"fixture-topup-"+i,units:1000+i,state:"requested",receiptId:null}));
await c.route(origin+"/api/**",r=>{
 const path=new URL(r.request().url()).pathname;
 if(path==="/api/credits"){
  if(r.request().method()==="POST")apiWrites.push(r.request().postDataJSON());
  return r.fulfill({json:{application:{state:"approved",name:"Fixture agent"},onboarding:{state:"ready",alias:"12345678"},currentAgent:{stock:100,referralCode:"test-onboarding-token",directIssue:true},selected:null,agents:[],balance:7,requests:[],queue,canTopUp:false,canFulfil:true}});
 }
 if(path==="/api/connection-receipt")return r.fulfill({json:{items:[]}});
 if(path==="/api/agent-onboarding-link")return r.fulfill({json:{alias:"12345678"}});
 return r.fulfill({status:404,json:{error:"No fixture"}});
});
const p=await c.newPage();
await p.goto(origin+"/app/credits#agent-workspace");
const dock=p.getByRole("navigation",{name:"Wallet sections"});
const topUps=dock.getByRole("link",{name:"Home",exact:true});
await topUps.waitFor();
await p.getByRole("heading",{name:"Fund members",exact:true}).waitFor();
assert.equal(await topUps.getAttribute("aria-current"),"page");
assert.equal(await p.getByRole("button",{name:"Review top-up"}).count(),5);
assert.equal(await p.getByRole("heading",{name:"Personal spending balance",exact:true}).count(),0);
const pages=p.getByRole("group",{name:"Assigned top-up pages"});
await pages.getByRole("button",{name:"Next",exact:true}).click();
assert.equal(await p.getByRole("button",{name:"Review top-up"}).count(),4);
await p.getByRole("button",{name:"Review top-up"}).first().click();
const review=p.getByRole("dialog",{name:"Confirm top-up"});
await review.waitFor();await review.getByRole("button",{name:"Continue to confirmation"}).click();
assert.equal(await review.getByRole("button",{name:"Confirm fulfilment"}).isEnabled(),false);
await p.keyboard.press("Escape");await review.waitFor({state:"detached"});
await dock.getByRole("link",{name:"Wallet",exact:true}).click();
await p.getByRole("heading",{name:"Personal spending balance",exact:true}).waitFor();
assert.equal(await p.getByRole("heading",{name:"Fund members",exact:true}).count(),0);
await dock.getByRole("link",{name:"Receipts",exact:true}).click();
await p.getByRole("button",{name:"Load receipts"}).click();
await p.getByText("No connection charges yet.",{exact:true}).waitFor();
await dock.getByRole("link",{name:"Share",exact:true}).click();
await p.getByRole("button",{name:"Copy member onboarding link",exact:true}).waitFor();
await dock.getByRole("link",{name:"Receipts",exact:true}).click();
await p.getByRole("heading",{name:"Connection receipts",exact:true}).waitFor();
assert.deepEqual(apiWrites,[]);
for(const width of [320,375,390,768,1024,1440]){
 await p.setViewportSize({width,height:760});
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),"Credits overflow at "+width);
 if(width<1024){const nav=await dock.boundingBox();assert.ok(nav&&Math.abs(nav.y+nav.height-760)<=4,"Dock sits at the bottom");}
 assert.ok((await dock.getByRole("link",{name:"Share",exact:true}).boundingBox()).height>=44);
}
const connection="a7a1258d-b7ce-4718-93e6-069ecb184b4a";
await p.goto(origin+"/");
await p.goto(origin+"/app/credits#connection="+connection+"&credits=1250");
await p.getByRole("heading",{name:"Personal spending balance",exact:true}).waitFor();
await dock.getByRole("link",{name:"Receipts",exact:true}).click();
await p.reload();
await p.getByRole("heading",{name:"Connection receipts",exact:true}).waitFor();
assert.equal(await p.getByRole("link",{name:"Back to connection",exact:true}).getAttribute("href"),"/app?view=requests#connection-"+connection);
await p.goBack();
await p.getByRole("heading",{name:"Personal spending balance",exact:true}).waitFor();
await c.close();
console.log("Agent/credits: only one pane, verified checkout return, five-item pagination, safe review, preserved nav history and bottom dock at six widths.");
}finally{await browser.close();}
