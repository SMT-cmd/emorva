import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY?pathToFileURL(process.env.PLAYWRIGHT_ENTRY).href:"playwright-core");
const base=new URL(process.env.QA_BASE_URL||"http://127.0.0.1:4292");
assert.ok(["127.0.0.1","localhost"].includes(base.hostname));
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE,args:["--no-sandbox"]});
try{
 for(const width of [320,390,768]){
  const c=await browser.newContext({viewport:{width,height:830},serviceWorkers:"block"});
  const id="c58db59a-cbf0-4731-a1e6-20e898e55356",work=[];
  let state="both_accepted",confirmed=false;
  await c.route("**/*",async route=>{
   const req=route.request(),url=new URL(req.url());
   if(url.origin!==base.origin)return route.abort();
   if(!url.pathname.startsWith("/api/"))return route.continue();
   const send=json=>route.fulfill({json});
   const read=()=>({state,confirmed,details:{name:"Test match",age:28,city:"Lagos"}});
   if(url.pathname==="/api/email-signin")return send({signedIn:true,enabled:true});
   if(url.pathname==="/api/me")return send({id:"test-member",status:"active",ageAssurance:"passed",profile:{public_name:"Sample user",visibility:"hidden"},intents:[],wallets:[],introExchangeAvailable:true});
   if(url.pathname==="/api/introductions")return send({checkoutAvailable:false,requests:[{id,intent_id:"friends",state,direction:"sent",expires_at:new Date(Date.now()+3600000).toISOString(),websiteCheckout:true,introExchange:true}]});
   if(url.pathname==="/api/intro-exchange"){
    if(req.method()==="POST"){assert.deepEqual(req.postDataJSON(),{id,confirm:true});work.push("confirmation");confirmed=true;}
    return send(read());
   }
   if(url.pathname==="/api/introduction-contacts")return send({available:true,state,own:null,peer:null});
   if(url.pathname==="/api/website-checkout")work.push("payment");
   return send({enabled:false,signedIn:false});
  });
  const page=await c.newPage();page.setDefaultTimeout(10000);
  await page.goto(new URL("/app?view=requests",base).href);
  await page.getByRole("heading",{name:/Test match/}).waitFor();
  await page.getByRole("button",{name:"Yes, I want to connect",exact:true}).click();
  await page.getByText(/Waiting for the other person to confirm/).waitFor();
  assert.deepEqual(work,["confirmation"]);
  assert.equal(await page.getByLabel("Telegram username").count(),0);
  await page.getByRole("button",{name:"Refresh requests",exact:true}).waitFor();
  state="pending_payment";
  await page.getByRole("button",{name:"Refresh requests",exact:true}).click();
  await page.getByText("Both people must save the contact details they want to share before payment.").waitFor();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.deepEqual(work,["confirmation"]);
  await c.close();
  console.log(width+"px: private introduction, final consent and contact-before-payment states");
 }
}finally{await browser.close();}
