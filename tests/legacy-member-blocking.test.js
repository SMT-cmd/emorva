import {test} from "node:test";
import assert from "node:assert/strict";
import {createHmac,randomUUID} from "node:crypto";
import {readFileSync} from "node:fs";
import {boot} from "./helpers/website-fixture.js";
import {onRequestPost as search} from "../functions/api/search.js";
import {onRequestGet as inbox,onRequestPost as invite} from "../functions/api/introductions.js";
import {onRequestPost as decide} from "../functions/api/introduction-decision.js";
import {onRequestPost as oldDecision} from "../functions/api/intro-decision.js";
import {onRequestPost as contact} from "../functions/api/contact-consent.js";
import {onRequestGet as quote} from "../functions/api/connection-quote.js";
import {onRequestPost as report} from "../functions/api/member-report.js";
import {onRequestPost as blocking} from "../functions/api/member-blocking.js";
import {notifyMember} from "../functions/_lib/notifications.js";
import {getEligibleTelegramMedia} from "../functions/_lib/telegram-profile-media.js";
import {seal} from "../functions/_lib/private.js";

const origin="https://emorva.example";
const mac=(key,value)=>createHmac("sha256",key).update(value).digest();
const sign=(env,id)=>{
 const q=new URLSearchParams({auth_date:String(Math.floor(Date.now()/1000)),user:JSON.stringify({id})});
 q.set("hash",mac(mac("WebAppData",env.TELEGRAM_BOT_TOKEN),[...q].sort().map(a=>a.join("=")).join("\n")).toString("hex"));
 return "tma "+q.toString();
};
const filters={intent:"friends",city:"Lagos",minAge:18,maxAge:60};

function setup(){
 const {raw,env}=boot();
 for(const name of ["free-availability","telegram-media-consent","member-blocking"]){
  raw.exec(readFileSync(new URL("../database/staged/"+name+".sql",import.meta.url),"utf8"));
 }
 Object.assign(env,{MEMBER_BLOCKING_ENABLED:"true",MEMBER_BLOCKING_GUARDS_REQUIRED:"true",FREE_AVAILABILITY_ENABLED:"true",TELEGRAM_BOT_TOKEN:"fixture-only",TELEGRAM_MEMBER_NOTIFICATIONS_ENABLED:"true",MEMBER_REPORTS_ENABLED:"true",REPORT_REVIEW_ENABLED:"true"});
 const a=randomUUID(),b=randomUUID();
 for(const [id,tg] of [[a,"101"],[b,"102"]]){
  raw.prepare("INSERT INTO members(id,telegram_user_id,status,adult_assurance_status) VALUES(?,?,'active','passed')").run(id,tg);
  raw.prepare("INSERT INTO member_profiles(member_id,public_name,age_years,city,visibility,permits_invites) VALUES (?,'Synthetic member',28,'Lagos','discovery',1)").run(id);
  raw.prepare("INSERT INTO member_intents(member_id,intent_id) VALUES (?,'friends')").run(id);
  assert.ok(raw.prepare("SELECT 1 FROM member_free_availability WHERE member_id=? AND ends_at>unixepoch()").get(id));
  raw.prepare("INSERT INTO staged_website_notification_optins(member_id) VALUES(?)").run(id);
 }
 const run=(fn,tg,body,extra={},query="")=>fn({env,request:new Request(origin+"/api/fixture"+query,{
  method:body===undefined?"GET":"POST",
  headers:{origin,authorization:sign(env,tg),...(body===undefined?{}:{"content-type":"application/json"}),...extra},
  ...(body===undefined?{}:{body:JSON.stringify(body)})
 })});
 const finder=(tg,key=randomUUID())=>run(search,tg,filters,{"idempotency-key":key}).then(async r=>{assert.equal(r.status,200);return r.json();});
 const seed=(state="requested")=>{
  const id=randomUUID();
  raw.prepare("INSERT INTO introduction_requests(id,requester_id,recipient_id,intent_id,state,requester_approved_at,recipient_approved_at,expires_at) VALUES (?,?,?,'friends',?,datetime('now'),CASE WHEN ?='requested' THEN NULL ELSE datetime('now') END,datetime('now','+1 hour'))")
   .run(id,a,b,state,state);
  return id;
 };
 const block=(by,peer)=>raw.prepare("INSERT INTO member_blocks(blocker_id,blocked_id) VALUES(?,?)").run(by,peer);
 return {raw,env,a,b,run,finder,seed,block};
}

test("legacy discovery and receipt replay become reciprocal, and either party loses invitation access",async t=>{
 const {raw,a,b,run,finder}=setup();t.after(()=>raw.close());
 const key=randomUUID();
 assert.equal((await finder(101,key)).matches[0].id,b);
 assert.equal((await finder(102)).matches[0].id,a);
 assert.equal((await run(blocking,102,{action:"block",memberId:a})).status,200);
 assert.deepEqual((await finder(101,key)).matches,[]);
 assert.deepEqual((await finder(102)).matches,[]);
 assert.equal((await run(invite,101,{recipientId:b,intent:"friends"})).status,404);
 assert.equal((await run(invite,102,{recipientId:a,intent:"friends"})).status,404);
 assert.equal(raw.prepare("SELECT count(*) n FROM introduction_requests").get().n,0);
 assert.equal((await run(blocking,101,{action:"unblock",memberId:b})).status,200,"cannot undo the other person's block");
 assert.deepEqual((await finder(101)).matches,[]);
});

test("a block committed while writing a new search receipt prevents stale profile exposure",async t=>{
 const {raw,env,a,b,block,finder}=setup();t.after(()=>raw.close());
 const batch=env.DB.batch.bind(env.DB);
 env.DB.batch=async statements=>{
  const r=await batch(statements);
  if(raw.prepare("SELECT count(*) n FROM search_requests").get().n&&!raw.prepare("SELECT count(*) n FROM member_blocks").get().n)block(b,a);
  return r;
 };
 const result=await finder(101);
 assert.deepEqual(result.matches,[]);
 assert.match(result.message,/no longer available/i);
});

test("blocked legacy requests stay closed after unblock; protect contact, quote, notices, and media while keeping a report path",async t=>{
 const {raw,env,a,b,run,seed,block}=setup();t.after(()=>raw.close());
 const sends=[];t.mock.method(globalThis,"fetch",async (url,options)=>{
  assert.ok(String(url).startsWith("https://api.telegram.org/botfixture-only/"));sends.push(JSON.parse(options.body));
  return new Response("{}",{status:200});
 });
 const pending=seed(),mutual=seed("both_accepted");
 const phone=await seal(env,"+12025550102"),email=await seal(env,"fixture@example.test");
 raw.prepare("INSERT INTO member_private_contacts(member_id,email_encrypted,email_iv,phone_encrypted,phone_iv) VALUES(?,?,?,?,?)").run(a,email.encrypted,email.iv,phone.encrypted,phone.iv);
 raw.prepare("INSERT INTO profile_media(id,member_id,telegram_file_id,media_type,audience,moderation_status) VALUES('media',?,'fixture','photo','approved-only','approved')").run(a);
 raw.prepare("INSERT INTO staged_telegram_media_grants(connection_id,media_id,recipient_id,scope) VALUES(?,'media',?,'mutual')").run(mutual,b);
 const file=()=>getEligibleTelegramMedia(env,{connectionId:mutual,mediaId:"media",scope:"mutual",verifiedRecipient:"102"});
 const announce=(to,from,id)=>notifyMember(env,to,"An update is available.",{fromMemberId:from,interactionId:id});
 assert.equal((await run(contact,101,{introductionId:mutual,approve:true})).status,200);
 assert.equal((await run(quote,101,undefined,{},"?channel=telegram&id="+mutual)).status,200);
 assert.equal(await file(),null,"Unpaid legacy connections never release files");
 assert.equal(await announce(b,a,pending),true);
 assert.equal(sends.length,1);
 block(b,a);
 assert.deepEqual((await (await run(inbox,101)).json()).requests,[]);
 assert.deepEqual((await (await run(inbox,102)).json()).requests,[]);
 assert.equal((await run(decide,102,{id:pending,decision:"accept"})).status,409);
 assert.equal((await run(oldDecision,102,{id:pending,action:"accept"})).status,404);
 assert.equal((await run(contact,101,{introductionId:mutual,approve:true})).status,404);
 assert.equal((await run(quote,101,undefined,{},"?channel=telegram&id="+mutual)).status,404);
 assert.equal(await file(),null);
 assert.equal(await announce(a,b,pending),false);
 assert.equal(await announce(b,a,pending),false);
 assert.equal(sends.length,1,"blocked parties receive no new Telegram call");
 assert.equal((await run(report,101,{memberId:b,kind:"unwanted_contact"})).status,200);
 assert.equal(raw.prepare("SELECT count(*) n FROM reports").get().n,1);
 assert.equal(raw.prepare("SELECT count(*) n FROM introduction_contact_consents WHERE withdrawn_at IS NULL").get().n,0);
 assert.equal((await run(blocking,102,{action:"unblock",memberId:a})).status,200);
 assert.equal((await run(oldDecision,102,{id:pending,action:"accept"})).status,404);
 assert.equal(await announce(b,a,pending),false);
 assert.equal(await file(),null);
 const freshInvite=await run(invite,101,{recipientId:b,intent:"friends"});
 assert.equal(freshInvite.status,200);
 assert.notEqual((await freshInvite.json()).id,pending);
});

test("hiding block controls does not remove existing reciprocal protection",async t=>{
 const {raw,env,a,b,run,finder,seed,block}=setup();t.after(()=>raw.close());
 const key=randomUUID(),connection=seed();
 assert.equal((await finder(101,key)).matches[0].id,b);
 block(a,b);
 env.MEMBER_BLOCKING_ENABLED="false";
 assert.equal((await run(blocking,102,{action:"block",memberId:a})).status,404);
 assert.deepEqual((await finder(101,key)).matches,[]);
 assert.deepEqual((await finder(102)).matches,[]);
 assert.deepEqual((await (await run(inbox,101)).json()).requests,[]);
 assert.equal((await run(oldDecision,102,{id:connection,action:"accept"})).status,404);
});

test("a block just before contact approval is authoritative at the write",async t=>{
 const {raw,env,a,b,run,seed,block}=setup();t.after(()=>raw.close());
 const id=seed("both_accepted"),phone=await seal(env,"+12025550102"),email=await seal(env,"fixture@example.test");
 raw.prepare("INSERT INTO member_private_contacts(member_id,email_encrypted,email_iv,phone_encrypted,phone_iv) VALUES(?,?,?,?,?)").run(a,email.encrypted,email.iv,phone.encrypted,phone.iv);
 const original=env.DB.prepare.bind(env.DB);
 let injected=false;
 env.DB.prepare=sql=>{
  if(sql.startsWith("INSERT INTO introduction_contact_consents")&&!injected){injected=true;block(b,a);}
  return original(sql);
 };
 assert.equal((await run(contact,101,{introductionId:id,approve:true})).status,404);
 assert.equal(injected,true);
 assert.equal(raw.prepare("SELECT count(*) n FROM introduction_contact_consents").get().n,0);
});
