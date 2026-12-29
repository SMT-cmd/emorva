// Tests the real member route against synthetic API responses and locally generated images.
// Nothing is sent to the live application or verification provider.
import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
const origin=process.env.EMORVA_QA_URL||"http://127.0.0.1:4498";
assert.match(origin,/^http:\/\/(?:localhost|127\.0\.0\.1):\d+$/);
const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY?pathToFileURL(process.env.PLAYWRIGHT_ENTRY).href:"playwright");
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||chromium.executablePath(),args:["--no-sandbox"]});
try{
 for(const width of [320,390,768,1440]){
  const c=await browser.newContext({viewport:{width,height:width===320?568:844},hasTouch:width<768,serviceWorkers:"block",reducedMotion:"reduce"});
  await c.route("https://**/*",r=>r.abort());
  let review=width===390?"retry":"unverified",writes=[],failFirst=width===390;
  const id="00112233-4455-6677-8899-aabbccddeeff";
  const profile={public_name:"Fixture only",age_years:25,gender:"female",city:"Lagos",visibility:"hidden",bio:"Synthetic QA profile"};
  await c.route(origin+"/api/**",async r=>{
   const path=new URL(r.request().url()).pathname,write=r.request().method()==="POST",ok=json=>r.fulfill({json});
   if(path==="/api/email-signin")return ok({signedIn:true,enabled:true});
   if(path==="/api/telegram-web-signin")return ok({signedIn:false,enabled:false});
   if(path==="/api/me")return ok({id:"fixture-member",status:"pending",ageAssurance:"unverified",profile,intents:[],wallets:[],telegramOnboarding:{linked:false}});
   if(path==="/api/member-portrait")return ok({photo:write?r.request().postDataJSON().photo||null:null});
   if(path==="/api/age-assurance"){
    if(!write)return ok({mode:"manual",state:review,id:review==="pending"?id:undefined});
    const data=r.request().postDataJSON();writes.push(data);
    if(data.action==="submit"){
     assert.equal(data.age,25);assert.equal(data.consent,true);assert.equal(data.version,"manual-v1");
     assert.equal(data.telegram,width!==390);assert.match(data.selfie,/^data:image\/jpeg;base64,/);assert.match(data.document,/^data:image\/jpeg;base64,/);
     assert.notEqual(data.selfie,data.document);
     if(failFirst){failFirst=false;return r.fulfill({status:503,json:{error:"Fixture interrupted. Refresh to confirm."}})}
     review="pending";return ok({state:review,id});
    }
    assert.deepEqual(data,{action:"withdraw",id});review="withdrawn";return ok({state:review});
   }
   return r.fulfill({status:404,json:{error:"Fixture unavailable"}});
  });
  const p=await c.newPage();
  // Production CSP permits data: image previews but not blob: URLs.
  await c.route(origin+"/app?**",async r=>{
   const response=await r.fetch();
   await r.fulfill({response,headers:{...response.headers(),"content-security-policy":"default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'"}});
  });
  await p.goto(origin+"/app?view=profile&section=age");
  await p.getByRole("heading",{name:"Age verification",exact:true}).waitFor();
  const card=p.getByRole("region",{name:"18+ age verification"});
  const selfie=card.getByLabel("1. Headshot"),doc=card.getByLabel("2. Photo ID"),consent=card.getByRole("checkbox",{name:/I’m 18 or older/}),submit=card.getByRole("button",{name:"Submit for review"});
  await selfie.waitFor();
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.equal(await submit.isDisabled(),true);
  // Use colored, text-marked canvases, not real faces or documents.
  const synthetic=async(color,label,w=360,h=300)=>Buffer.from(await p.evaluate(({color,label,w,h})=>{
   const c=document.createElement("canvas");c.width=w;c.height=h;const ctx=c.getContext("2d");ctx.fillStyle=color;ctx.fillRect(0,0,w,h);ctx.font="24px sans-serif";ctx.fillStyle="white";ctx.fillText(label,4,40);return c.toDataURL("image/png").split(",")[1];
  },{color,label,w,h}),"base64");
  const head={name:"synthetic-headshot.png",mimeType:"image/png",buffer:await synthetic("#75495d","QA HEADSHOT")};
  const photoid={name:"synthetic-id.png",mimeType:"image/png",buffer:await synthetic("#376362","QA ID")};
  const tiny={name:"tiny.png",mimeType:"image/png",buffer:await synthetic("red","tiny",30,30)};
  const bad={name:"invalid.txt",mimeType:"text/plain",buffer:Buffer.from("Synthetic bad image")};
  await selfie.setInputFiles(tiny);await card.getByRole("alert").filter({hasText:/larger, clearer/}).waitFor();
  await selfie.setInputFiles(bad);await card.getByRole("alert").filter({hasText:/photo under 20 MB/}).waitFor();
  await selfie.setInputFiles(head);await card.getByText("1 of 2 added").waitFor();
  assert.ok(await card.locator(".age-photo[data-state=ready] img").evaluate(img=>img.complete&&img.naturalWidth>0));
  await doc.setInputFiles(photoid);await card.getByText("2 of 2 added").waitFor();
  assert.equal(await card.locator(".age-photo[data-state=ready] img").count(),2);
  assert.equal(await submit.isDisabled(),true);assert.equal(writes.length,0);
  for(const field of await card.locator(".age-photo").all()){const b=await field.boundingBox();assert.ok(b&&b.height>=44&&b.x>=0&&b.x+b.width<=width+1)}
  if(width===390)await card.getByRole("checkbox",{name:/Notify me on Telegram/}).uncheck();
  await consent.check();assert.equal(await submit.isEnabled(),true);
  if(width===390){
   await submit.click();await card.getByRole("alert").filter({hasText:/Fixture interrupted/}).waitFor();assert.equal(writes.length,1);
   assert.equal(await card.locator(".age-photo[data-state=ready]").count(),2);
   await card.getByRole("button",{name:"Refresh status"}).click();
   await submit.waitFor();assert.equal(writes.length,1);
  }
  if(process.env.EMORVA_QA_ARTIFACTS&&width===390)await p.screenshot({path:process.env.EMORVA_QA_ARTIFACTS+"/age-review-390.png",fullPage:true,animations:"disabled"});
  await submit.click();
  await p.getByRole("heading",{name:"Profile picture (optional)"}).waitFor();
  const profilePhoto=p.getByRole("region",{name:"Private profile picture"});
  await profilePhoto.locator("input[type=file]").setInputFiles(head);
  await profilePhoto.getByRole("button",{name:"Save and share with founder"}).click();
  await profilePhoto.getByText("Profile picture saved.").waitFor();
  await profilePhoto.getByRole("button",{name:"Remove picture"}).click();
  await profilePhoto.getByText("Profile picture removed.").waitFor();
  await p.getByRole("button",{name:"Check review status"}).click();
  await card.getByRole("heading",{name:"Awaiting review"}).waitFor();
  assert.equal(await card.locator(".age-photo-preview img").count(),0);
  assert.equal(writes.filter(x=>x.action==="submit").length,width===390?2:1);
  await p.reload();await card.getByRole("heading",{name:"Awaiting review"}).waitFor();
  await card.getByText("Need to replace your photos?").click();
  await card.getByRole("button",{name:"Withdraw and remove photos"}).click();
  await selfie.waitFor();assert.equal(await card.getByText("0 of 2 added").count(),1);assert.equal(await submit.isDisabled(),true);
  assert.equal(writes.filter(x=>x.action==="withdraw").length,1);
  await c.close();console.log(width+"px: private previews, two-photo/consent gate, errors, pending/reload and withdrawal passed");
 }
}finally{await browser.close();}
