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
  const candidate="f58db59a-cbf0-4731-a1e6-20e898e55357",nextCandidate="a58db59a-cbf0-4731-a1e6-20e898e55358";
  let state="requested",confirmed=false,linked=true,uploadConsent=false;
  await c.route("**/*",async route=>{
   const req=route.request(),url=new URL(req.url());
   if(url.origin!==base.origin)return route.abort();
   if(!url.pathname.startsWith("/api/"))return route.continue();
   const send=json=>route.fulfill({json});
   const read=()=>({state,confirmed,details:{name:"Test match",age:28,city:"Lagos"}});
   if(url.pathname==="/api/email-signin")return send({signedIn:true,enabled:true});
   if(url.pathname==="/api/me")return send({id:"test-member",status:"active",ageAssurance:"passed",profile:{public_name:"Sample user",visibility:"hidden"},intents:[],wallets:[],introExchangeAvailable:true,telegramAlbumEnabled:true,telegramOnboarding:{linked}});
   if(url.pathname==="/api/telegram-account-link")return send({enabled:true,linked});
   if(url.pathname==="/api/telegram/album")return send({linked,saved:0,photos:0,videos:0,shared:0,uploadConsent});
   if(url.pathname==="/api/search")return send({matches:[{id:candidate,name:"First match",age:28,city:"Lagos"},{id:nextCandidate,name:"Next match",age:29,city:"Lagos"}]});
   if(url.pathname==="/api/introduction-decision"){assert.deepEqual(req.postDataJSON(),{id,decision:"accept",confirmIntroduction:true,shareIntroMedia:true});work.push("reciprocity");state="both_accepted";return send({ok:true});}
   if(url.pathname==="/api/introductions"&&req.method()==="POST"){assert.deepEqual(req.postDataJSON(),{recipientId:nextCandidate,intent:"casual",confirmIntroduction:true,shareIntroMedia:true});work.push("initial-interest");return send({ok:true,id});}
   if(url.pathname==="/api/introductions")return send({checkoutAvailable:false,requests:[{id,intent_id:"friends",state,direction:"received",expires_at:new Date(Date.now()+3600000).toISOString(),websiteCheckout:true,introExchange:true}]});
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
  const accept=page.getByRole("button",{name:"I’m interested too",exact:true});
  const consent=page.getByRole("checkbox",{name:/I agree to share my display name/});
  assert.equal(await consent.isChecked(),false);
  assert.equal(await accept.isEnabled(),false);
  assert.deepEqual(work,[]);
  await consent.check();
  await consent.uncheck();
  assert.equal(await accept.isEnabled(),false);
  await consent.check();
  await accept.click();
  const done=page.getByRole("button",{name:"Done",exact:true});
  await done.click();
  await page.getByRole("button",{name:"Yes, I want to connect",exact:true}).click();
  await page.getByText(/Waiting for the other person to confirm/).waitFor();
  assert.deepEqual(work,["reciprocity","confirmation"]);
  assert.equal(await page.getByLabel("Telegram username").count(),0);
  await page.getByRole("button",{name:"Refresh requests",exact:true}).waitFor();
  state="pending_payment";
  await page.getByRole("button",{name:"Refresh requests",exact:true}).click();
  await page.getByText("Both people must save the contact details they want to share before payment.").waitFor();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.deepEqual(work,["reciprocity","confirmation"]);
  await page.goto(new URL("/app?view=discover",base).href);
  await page.getByRole("button",{name:"Continue",exact:true}).click();
  await page.getByRole("textbox",{name:"Town or city (optional)"}).fill("Lagos");
  await page.getByRole("button",{name:"Continue",exact:true}).click();
  await page.getByRole("button",{name:"Find compatible people",exact:true}).click();
  const initial=page.getByRole("button",{name:"Show interest",exact:true});
  await initial.waitFor();
  assert.equal(await initial.isEnabled(),false);
  await consent.check();
  await page.getByRole("button",{name:"Next profile",exact:true}).click();
  assert.equal(await consent.isChecked(),false);
  assert.equal(await initial.isEnabled(),false);
  await consent.check();
  await initial.click();
  await page.getByRole("heading",{name:"Interest sent",exact:true}).waitFor();
  assert.deepEqual(work,["reciprocity","confirmation","initial-interest"]);
  linked=false;
  await page.goto(new URL("/app?view=profile&section=media",base).href);
  await page.getByText("Link Telegram before adding media.",{exact:true}).waitFor();
  assert.equal(await page.getByRole("heading",{name:"Telegram album",exact:true}).count(),0);
  linked=true;
  await page.getByRole("button",{name:"Link Telegram",exact:true}).click();
  await page.getByRole("button",{name:"Continue to photos & videos",exact:true}).click();
  await page.getByRole("link",{name:"open @EmorvaBot and tap Agree",exact:true}).waitFor();
  assert.equal(await page.getByLabel("Choose a photo",{exact:true}).count(),0);
  uploadConsent=true;
  await page.reload();
  await page.getByRole("heading",{name:"Telegram album",exact:true}).waitFor();
  await page.getByText("Nothing in your album yet.",{exact:false}).waitFor();
  assert.equal(await page.getByRole("link",{name:"open @EmorvaBot and tap Agree",exact:true}).count(),0);
  await c.close();
  console.log(width+"px: required consent for initial and returned interest; final consent, contact gate and one-time upload checklist");
 }
}finally{await browser.close();}
