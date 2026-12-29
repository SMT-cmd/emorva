import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {binding} from "../../tests/helpers/d1-sqlite.js";
import {emailCookie,emailSession} from "../../functions/_lib/email-signin.js";
import {onRequestGet,onRequestPost} from "../../functions/api/age-assurance.js";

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
 const db=new DatabaseSync(":memory:");
 for(const file of ["schema.sql","staged/email-web-session.sql","staged/manual-age.sql"]){
  db.exec(readFileSync(new URL("../../database/"+file,import.meta.url),"utf8"));
 }
 const env={DB:binding(db),EMAIL_SIGNIN_ENABLED:"true",EMORVA_AUTH_URL:"https://fixture.supabase.co",EMORVA_AUTH_PUBLISHABLE_KEY:"sb_publishable_fixture"};
 const subject="b39d5632-cda8-4cb5-9d8d-f46574ef7293",other="3f81afe7-fc7a-4786-9739-df4e0303f439";

 const cookie=async id=>emailCookie(await emailSession(env,{id,email_confirmed_at:"2026-01-01"},{enroll:true})).split(";")[0];
 const author=await cookie(subject),another=await cookie(other);

 db.exec("CREATE TABLE staged_founder_roles(member_id TEXT PRIMARY KEY)");
 db.exec(readFileSync(new URL("../../database/staged/age-alerts.sql",import.meta.url),"utf8"));
 db.prepare("INSERT INTO staged_founder_roles VALUES(?)").run("email:"+other);
 db.prepare("INSERT INTO member_profiles(member_id,public_name,age_years) VALUES(?,?,?)").run("email:"+subject,"Member",25);
 const files=new Map();
 Object.assign(env,{FOUNDER_SUPABASE_SIGNIN_ENABLED:"true",FOUNDER_SUPABASE_SUBJECT:other,REVIEW_PHOTOS:{
  put:async(k,v)=>files.set(k,v),get:async k=>files.has(k)?{json:()=>JSON.parse(files.get(k))}:null,
  head:async k=>files.has(k),delete:async k=>files.delete(k)
 }});
 const post=(cookie,b,from=origin)=>onRequestPost({env,request:new Request(origin+"/api/age-assurance",{method:"POST",headers:{origin:from,cookie,"content-type":"application/json"},body:JSON.stringify(b)})});
 const get=(cookie,s="")=>onRequestGet({env,request:new Request(origin+"/api/age-assurance"+s,{headers:{cookie}})});

  let id;
  if(width===320)await c.addInitScript(()=>{window.restoreBitmap=window.createImageBitmap;window.createImageBitmap=undefined});
  if(width===768)await c.addInitScript(()=>{const native=window.createImageBitmap;window.createImageBitmap=(...args)=>args[0] instanceof File?native(...args):Promise.reject(new Error("Unsupported bitmap"))});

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
     const response=await post(author,data);
     assert.equal(response.status,200);
     const saved=await response.json();id=saved.id;review=saved.state;
     assert.equal(review,"pending");
     const queue=await (await get(another,"?queue")).json();
     assert.equal(queue.items[0].id,id);
     const images=await (await post(another,{id,action:"view"})).json();
     assert.ok(images.document===data.document&&images.selfie===data.selfie);
     return ok(saved);
    }
    assert.deepEqual(data,{action:"withdraw",id});const withdrawn=await post(author,data);assert.equal(withdrawn.status,200);assert.equal(files.size,0);review="withdrawn";return ok(await withdrawn.json());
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
  const chooser=p.waitForEvent("filechooser");await selfie.click();await (await chooser).setFiles(width===320?{...head,mimeType:"application/octet-stream",name:"phone-image"}:head);await card.getByText("1 of 2 added").waitFor();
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
  if(width===320)await p.evaluate(()=>{window.createImageBitmap=window.restoreBitmap});
  await profilePhoto.locator("input[type=file]").setInputFiles(head);
  await profilePhoto.getByRole("button",{name:"Share privately with our team"}).click();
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
  db.close();await c.close();console.log(width+"px: private previews, two-photo/consent gate, errors, pending/reload and withdrawal passed");
 }
 // Simulate a response lost after the approval and referral were committed.
 {
  const c=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:"block"});
  await c.route("https://**/*",r=>r.abort());
  let writes=0;
  const applicant={id:"fixture-agent",name:"Demo agent"};
  await c.route(origin+"/api/**",async route=>{
   const url=new URL(route.request().url());
   if(url.pathname==="/api/founder-signin")return route.fulfill({json:{signedIn:true,provider:"telegram"}});
   if(url.pathname==="/api/founder-workspace"){
    if(route.request().method()==="POST"){
     assert.deepEqual(route.request().postDataJSON(),{action:"approve",memberId:applicant.id});
     writes++;return route.abort("failed");
    }
    if(url.searchParams.has("application"))return route.fulfill({json:{application:{...applicant,state:writes?"approved":"pending",onboarding:writes?{state:"verification-required"}:null}}});
    return route.fulfill({json:{founderId:"fixture-owner",pendingCount:writes?0:1,firstPending:writes?null:{...applicant,state:"pending"},agents:writes?[{...applicant,state:"approved",stock:0}]:[],issuance:[],canIssue:false,agencyEnabled:false}});
   }
   return route.fulfill({status:404,json:{error:"Fixture unavailable"}});
  });
  const p=await c.newPage();
  await p.goto(origin+"/founder#founder-today");
  await p.getByRole("link",{name:"Review next application"}).click();
  await p.getByRole("button",{name:"Approve",exact:true}).click();
  await p.getByRole("button",{name:"Confirm approval",exact:true}).click();
  const dialog=p.getByRole("dialog",{name:"Application approved",exact:true});
  await dialog.waitFor();await dialog.getByRole("button",{name:"Done",exact:true}).click();
  await p.locator("#founder-application").getByRole("link",{name:"Manage agents",exact:true}).click();
  await p.locator("#founder-agents").getByText("Demo agent",{exact:true}).waitFor();
  assert.equal(writes,1);await c.close();console.log("Founder approval recovered after lost response with one write");
 }
}finally{await browser.close();}
