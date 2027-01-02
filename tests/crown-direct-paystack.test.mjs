import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {binding} from "./helpers/d1-sqlite.js";
import {CROWN_ORIGIN,crownCollecting,crownRules,decemberCrownClose,decemberCrownStart,
  directCrownConfig,liveCrownConfig,liveCrownPublic,liveLeaderboard} from "../functions/_lib/crown-build-wave.js";
import {receiveCrownPaystackEvent,startDirectCrownOrder,refreshDirectCrownOrder} from "../functions/_lib/crown-paystack.js";
const round={id:"christmas-2026",opens_ms:decemberCrownStart+3600000,closes_ms:decemberCrownClose};
const created=round.opens_ms+10000,paid=created+20000,verified=round.closes_ms+30000;
const rules=[
 "Voting closes: 31 December 2026 at 23:59:59 WAT (1 January 2027 at 00:00 WAT exclusive).",
 "Voting price: NGN 50.00 per vote; 2 to 1,000 whole votes per checkout.",
 "Contest qualification: 1500 confirmed on-time votes.",
 "Organizer-funded fixed prize: NGN 100000.00."
].join("\n");
const digest=createHash("sha256").update(rules).digest("hex");
const purchaseId="c1fa1d17-faae-4be0-9d2f-53955db25c1c";
const ref="crown-direct-"+purchaseId, buyer={id:"supporter",status:"active",adult_assurance_status:"passed"};
const body={slug:"entrant",votes:2,purchaseId,email:"fixture@example.test",rulesDigest:digest,voterTermsVersion:"guest-18-v1",adultConfirmed:true,acceptRules:true};
const checkoutUrl="https://checkout.paystack.com/fixture-opaque-url";
const base={CROWN_PAYMENT_ROUTE:"paystack-direct",EMORVA_PAYSTACK_MERCHANT_ID:"2159180",
 EMORVA_PAYSTACK_SECRET_KEY:"sk_live_fixture-only-never-real-payment",
 EMORVA_PAYSTACK_ENABLED:"approved",
 CROWN_DIRECT_PAYSTACK_SCHEMA:"ready",CROWN_DIRECT_PAYSTACK_PUBLIC:"approved",
 CROWN_DIRECT_PAYSTACK_OWNER_RULES:"approved",CROWN_DIRECT_PAYSTACK_PRIZE_FUNDED:"approved",
 CROWN_DIRECT_PAYSTACK_COLLECTION:"approved",CROWN_DIRECT_PAYSTACK_PROVIDER_APPROVAL:"approved",
 CROWN_DIRECT_PAYSTACK_RISK_OPERATIONS:"approved",CROWN_DIRECT_PAYSTACK_EMAIL_SECRET:"fixture-email-secret-not-provider-1234",
 CROWN_DIRECT_PAYSTACK_RULES_SHA256:digest};
function fixture(t){
 const raw=new DatabaseSync(":memory:");t.after(()=>raw.close());
 for(const file of ["crown-build-wave-live.sql","crown-direct-paystack.sql"])
   raw.exec(readFileSync(new URL("../database/staged/"+file,import.meta.url),"utf8"));
 raw.prepare("INSERT INTO crown_rounds VALUES(?,?,?,1)").run(round.id,round.opens_ms,round.closes_ms);
 raw.prepare("INSERT INTO crown_entries VALUES(?,?,?,?,?,?,?,NULL)").run(round.id,body.slug,"contestant","Contestant","fixture.jpg",round.opens_ms,round.opens_ms);
 raw.prepare("INSERT INTO crown_live_rules VALUES(?,?,?,?,?,?)").run(round.id,rules,digest,round.opens_ms,round.closes_ms,round.opens_ms-1000);
 raw.prepare("INSERT INTO crown_direct_entry_consents VALUES(?,?,?,?)").run(round.id,body.slug,digest,round.opens_ms);
 const db=binding(raw),env={...base,CROWN_BUILD_WAVE_DB:db};
 let requests=0;
 const open=overrides=>startDirectCrownOrder({env,origin:CROWN_ORIGIN,round,member:buyer,body,now:created,
   fetcher:async(url,request)=>{
    requests++;
    assert.equal(url,"https://api.paystack.co/transaction/initialize");
    assert.equal(request.method,"POST");
    const p=JSON.parse(request.body);
    assert.equal(p.reference,ref);assert.equal(p.amount,10000);
    assert.equal(p.currency,"NGN");assert.equal(p.email,body.email);
    assert.equal(p.callback_url,CROWN_ORIGIN+"/crown");
    assert.equal("split" in p,false);
    assert.equal("subaccount" in p,false);
    return Response.json({status:true,data:{reference:ref,authorization_url:checkoutUrl}});
   },...overrides});
 const capture=overrides=>receiveCrownPaystackEvent({env,event:{event:"charge.success",data:{reference:ref,id:12345}},
  now:verified,fetcher:async(url,request)=>{
   assert.equal(url,"https://api.paystack.co/transaction/verify/"+ref);assert.equal(request.method,"GET");
   return Response.json({status:true,data:{reference:ref,id:12345,status:"success",domain:"live",currency:"NGN",
     amount:10000,fees:100,paid_at:new Date(paid).toISOString(),...overrides?.provider}});
  },...overrides});
 const order=()=>raw.prepare("SELECT * FROM crown_live_orders WHERE reference=?").get(ref);
 const tally=async()=> (await liveLeaderboard(db,round.id))[0]?.votes??0;
 return {raw,db,env,open,capture,order,tally,requests:()=>requests};
}
test("canonical, dedicated, exact round and written independent approvals are mandatory; public entry may be available without paid votes",async t=>{
 const f=fixture(t);const cfg=directCrownConfig(f.env,CROWN_ORIGIN);
 assert.ok(cfg);assert.equal(liveCrownPublic(f.env,cfg),true);
 assert.equal(directCrownConfig(f.env,"https://emorva.pages.dev"),null);
 assert.equal(directCrownConfig({...f.env,DB:f.db},CROWN_ORIGIN),null);
 assert.equal(directCrownConfig({...f.env,EMORVA_PAYSTACK_MERCHANT_ID:"other"},CROWN_ORIGIN),null);
 assert.equal(liveCrownConfig({...f.env,CROWN_PAYMENT_ROUTE:"unknown"},CROWN_ORIGIN),null);
 const noCredentials={...f.env,EMORVA_PAYSTACK_SECRET_KEY:undefined,CROWN_DIRECT_PAYSTACK_PROVIDER_APPROVAL:undefined};
 assert.equal(liveCrownPublic(noCredentials,directCrownConfig(noCredentials,CROWN_ORIGIN)),true);
 assert.equal(crownCollecting(noCredentials,directCrownConfig(noCredentials,CROWN_ORIGIN)),false);
 for(const flag of ["CROWN_DIRECT_PAYSTACK_COLLECTION","CROWN_DIRECT_PAYSTACK_PROVIDER_APPROVAL",
  "CROWN_DIRECT_PAYSTACK_OWNER_RULES","CROWN_DIRECT_PAYSTACK_PRIZE_FUNDED","CROWN_DIRECT_PAYSTACK_RISK_OPERATIONS",
  "EMORVA_PAYSTACK_ENABLED"]){
   await assert.rejects(f.open({env:{...f.env,[flag]:undefined}}),/Voting is closed/);
 }
 await assert.rejects(f.open({env:{...f.env,CROWN_DIRECT_PAYSTACK_RULES_SHA256:"a".repeat(64)}}),/published rules/);
 assert.equal(await crownRules(f.db,{...round,closes_ms:round.closes_ms+1},f.env,created),null);
 assert.equal(await crownRules(f.db,{...round,id:"different"},f.env,created),null);
 assert.equal(f.requests(),0);
});
test("whole quantity bounds, adult verification, self-funding, time and explicit rules consent precede any provider initialization",async t=>{
 const f=fixture(t);
 for(const votes of [1,0,1001,2.5])await assert.rejects(f.open({body:{...body,votes}}),/2 to 1,000/);
 await assert.rejects(f.open({body:{...body,adultConfirmed:false}}),/18 or older/);
 await assert.rejects(f.open({member:{...buyer,adult_assurance_status:"failed"}}),/18 or older/);
 await assert.rejects(f.open({member:{...buyer,id:"contestant"}}),/existing order/);
 await assert.rejects(f.open({body:{...body,acceptRules:false}}),/published rules/);
 await assert.rejects(f.open({now:round.closes_ms}),/Voting is closed/);
 await assert.rejects(f.open({now:round.opens_ms-1}),/Voting is closed/);
 assert.equal(f.requests(),0);
});
test("verified provider URL, identical checkout retries, no vote from initialization or browser return",async t=>{
 const f=fixture(t);
 assert.equal(await f.open(),checkoutUrl);assert.equal(await f.open(),checkoutUrl);
 assert.equal(f.requests(),1);assert.equal(await f.tally(),0);assert.equal(f.order().state,"pending");
 await assert.rejects(f.open({member:{...buyer,id:"other"}}),/existing order/);
 await assert.rejects(f.open({body:{...body,email:"other@example.test"}}),/existing order/);
 assert.equal(f.requests(),1);
});
test("independent verified capture only, on-time late webhook counts once after gates switched off",async t=>{
 const f=fixture(t);await f.open();
 const drain={...f.env,CROWN_DIRECT_PAYSTACK_COLLECTION:undefined,CROWN_DIRECT_PAYSTACK_PUBLIC:undefined,
   CROWN_DIRECT_PAYSTACK_PROVIDER_APPROVAL:undefined,EMORVA_PAYSTACK_ENABLED:undefined};
 assert.equal(await f.capture({env:drain}),true);assert.equal(await f.capture({env:drain}),true);
 assert.equal(await f.tally(),2);assert.equal(f.order().paid_ms,paid);assert.equal(f.order().version,1);
 const row=f.raw.prepare("SELECT transaction_id,fees_minor FROM crown_direct_checkout").get();
 assert.equal(row.transaction_id,"12345");assert.equal(row.fees_minor,100);
});
test("mismatch, unexpected split, wrong reference/transaction and unverified provider result never count",async t=>{
 const f=fixture(t);await f.open();
 for(const provider of [{reference:"wrong"},{id:12346},{domain:"test"},{currency:"USD"},{amount:10001},{status:"pending"},
   {split:{code:"split"}},{subaccount:{id:1}},{paid_at:"not-a-date"},{integration:9999}]){
   await assert.rejects(f.capture({provider}),/confirmed|Unmatched/);
 }
 assert.equal(await f.tally(),0);assert.equal(f.order().state,"pending");
});
test("payment exactly at close, withdrawn entry or future capture is held; no late votes",async t=>{
 const a=fixture(t);await a.open();await a.capture({provider:{paid_at:new Date(round.closes_ms).toISOString()}});
 assert.equal(a.order().state,"review");assert.equal(await a.tally(),0);
 const b=fixture(t);await b.open();b.raw.prepare("UPDATE crown_entries SET withdrawn_ms=?").run(paid);
 await b.capture();assert.equal(b.order().state,"review");assert.equal(await b.tally(),0);
 const c=fixture(t);await c.open();await c.capture({now:paid-1});
 assert.equal(c.order().state,"review");assert.equal(await c.tally(),0);
});
test("signed refund/dispute events revoke counted votes or hold future capture, including ID-only event",async t=>{
 const f=fixture(t);await f.open();await f.capture();
 assert.equal(await f.tally(),2);
 const refund={event:"refund.processed",data:{transaction:12345}};
 assert.equal(await receiveCrownPaystackEvent({env:f.env,event:refund,now:verified+1000}),true);
 assert.equal(await f.tally(),0);assert.equal(f.order().state,"review");
 await f.capture();assert.equal(await f.tally(),0);
 assert.equal(f.raw.prepare("SELECT COUNT(*) n FROM crown_direct_payment_holds").get().n,1);
 const a=fixture(t);await a.open();
 assert.equal(await receiveCrownPaystackEvent({env:a.env,event:{event:"charge.dispute.create",data:{transaction:{id:12345,reference:ref}}},now:verified}),true);
 await a.capture();assert.equal(await a.tally(),0);assert.equal(a.order().state,"review");
});
test("uncertain provider initialization is not retried blindly",async t=>{
 const f=fixture(t);
 await assert.rejects(f.open({fetcher:async()=>{throw Error("network timeout")}}),/unavailable/);
 assert.equal(f.order().state,"review");await assert.rejects(f.open(),/existing order/);
 assert.equal(f.requests(),0);assert.equal(await f.tally(),0);
});
test("independently verified full refunds are recorded; partial refund remains held",async t=>{
 const a=fixture(t);await a.open();await a.capture();
 const event={event:"refund.processed",data:{id:910,transaction:12345}};
 const refund=(overrides={})=>async(url,request)=>{
   assert.equal(url,"https://api.paystack.co/refund/910");assert.equal(request.method,"GET");
   return Response.json({status:true,data:{id:910,transaction:12345,integration:2159180,
    domain:"live",currency:"NGN",status:"processed",amount:10000,deducted_amount:10000,fully_deducted:true,
    refunded_at:new Date(verified).toISOString(),...overrides}});
 };
 await receiveCrownPaystackEvent({env:a.env,event,now:verified+1000,fetcher:refund()});
 assert.equal(a.order().state,"refunded");assert.equal(await a.tally(),0);
 await a.capture();assert.equal(a.order().state,"refunded");
 const b=fixture(t);await b.open();await b.capture();
 await receiveCrownPaystackEvent({env:b.env,event,now:verified+1000,fetcher:refund({amount:5000,deducted_amount:5000,fully_deducted:false})});
 assert.equal(b.order().state,"review");assert.equal(await b.tally(),0);
});
test("direct leaderboard cannot expose an imported approved entry without pinned rules consent",async t=>{
 const f=fixture(t);
 assert.equal((await liveLeaderboard(f.db,round.id,digest)).length,1);
 f.raw.prepare("DELETE FROM crown_direct_entry_consents").run();
 assert.equal((await liveLeaderboard(f.db,round.id,digest)).length,0);
});

import { onRequestGet as contestantPage } from "../functions/vote/[round]/[slug].js";
test("public contestant profile exposes voting only when the approved collection is open",async t=>{
 const f=fixture(t);t.mock.method(Date,"now",()=>created);
 const args={params:{round:round.id,slug:body.slug},request:new Request(CROWN_ORIGIN+"/vote/"+round.id+"/"+body.slug)};
 const blocked=await contestantPage({...args,env:{...f.env,CROWN_DIRECT_PAYSTACK_COLLECTION:"disabled"}});
 assert.equal(blocked.status,200);const html=await blocked.text();assert.match(html,/Contestant/);assert.match(html,/0 votes/);assert.match(html,/Voting is not open/);assert.match(html,/og:description" content="[^"]*Voting is not open/);assert.match(html,/og:url" content="https:\/\/emorva.afrinethub.com.ng\/vote\/christmas-2026\/entrant"/);assert.match(html,/Share on WhatsApp/);assert.doesNotMatch(html,/Calculate support|Leaderboard|Qualification|Crown\?round=/);
 const open=await contestantPage({...args,env:f.env});assert.equal(open.status,200);const paid=await open.text();assert.match(paid,/Vote for Contestant/);assert.match(paid,/og:description" content="Vote for Contestant/);assert.match(paid,/\/crown\?round=christmas-2026&amp;entry=entrant/);assert.doesNotMatch(paid,/Calculate support|Qualification|Leaderboard/);
});

test("guest can pay once with an adult declaration and receives votes only on verified capture",async t=>{
 const f=fixture(t),guestId="guest:"+"a".repeat(64);
 await assert.rejects(f.open({member:null,guestId,body:{...body,adultConfirmed:false}}),/18 or older/);
 assert.equal(await f.open({member:null,guestId}),checkoutUrl);
 assert.equal(f.order().buyer,guestId);
 assert.equal(await f.tally(),0);
 await f.capture();await f.capture();
 assert.equal(await f.tally(),2);
});

import {loadFylCrownCandidate} from '../functions/_lib/crown-fyl-delivery.js';
test('FYL public portrait preview preserves FYL through vote, free entry, standings and sharing without payments',async t=>{
 const f=fixture(t);t.mock.method(Date,'now',()=>created);
 const url=CROWN_ORIGIN+'/vote/'+round.id+'/'+body.slug+'?agentInvite=fyl-connect';
 const r=await contestantPage({params:{round:round.id,slug:body.slug},request:new Request(url),env:f.env});assert.equal(r.status,200);const html=await r.text();
 assert.match(html,/og:image" content="https:\/\/emorva.afrinethub.com.ng\/api\/crown\?photo=fixture.jpg/);
 assert.match(html,/og:url" content="https:\/\/emorva.afrinethub.com.ng\/vote\/christmas-2026\/entrant\?agentInvite=fyl-connect/);
 assert.match(html,/href="\/fyl-connect\?return=%2Fcrown"/);assert.match(html,/href="\/fyl-connect\/crown#leaderboard"/);assert.match(html,/&amp;agentInvite=fyl-connect#votes/);assert.equal(f.requests(),0);
});
test('exact approved main receipt and fresh FYL-specific permission required for named mirror',async t=>{
 const f=fixture(t);for(const file of ['crown-channel-announcements.sql','crown-fyl-announcement-consents.sql'])f.raw.exec(readFileSync('database/staged/'+file,'utf8'));
 const m=new DatabaseSync(':memory:');t.after(()=>m.close());m.exec("CREATE TABLE members(id TEXT,status TEXT,adult_assurance_status TEXT); CREATE TABLE member_profiles(member_id TEXT,gender TEXT,age_years INTEGER); INSERT INTO members VALUES('contestant','active','passed'); INSERT INTO member_profiles VALUES('contestant','female',21)");
 const env={...f.env,DB:binding(m),CROWN_CHANNEL_ANNOUNCEMENTS:'approved'},event={round:round.id,slug:body.slug},chat='-123';
 const load=()=>loadFylCrownCandidate(env,event,chat,created);
 f.raw.prepare('INSERT INTO crown_channel_announcement_consents VALUES(?,?,?,?)').run(round.id,body.slug,created-1,'telegram-portrait-v1');
 f.raw.prepare('INSERT INTO crown_channel_announcements VALUES(?,?,?,?,?)').run(round.id,body.slug,created-2,created-1,99);assert.equal(await load(),null);
 f.raw.prepare('INSERT INTO crown_fyl_announcement_consents VALUES(?,?,?,?,?)').run(round.id,body.slug,created-1,'fyl-portrait-v1','-456');assert.equal(await load(),null);
 f.raw.prepare('UPDATE crown_fyl_announcement_consents SET chat_id=?').run(chat);assert.equal((await load())?.name,'Contestant');
 f.raw.exec('UPDATE crown_channel_announcements SET confirmed_ms=NULL');assert.equal(await load(),null);
 f.raw.prepare('UPDATE crown_channel_announcements SET confirmed_ms=?').run(created-1);m.exec("UPDATE members SET adult_assurance_status='pending'");assert.equal(await load(),null);
});

import {approvedCrownShareUrl} from "../shared/crown-sharing.ts";
test("a contestant's generated personal share URL serves their portrait and exact voting destination",async t=>{
 const f=fixture(t);t.mock.method(Date,"now",()=>created);
 for(const invite of [null,"fyl-connect"]){
  const url=approvedCrownShareUrl({signedIn:true,mine:"approved",round:round.id,slug:body.slug},CROWN_ORIGIN,invite);
  const response=await contestantPage({env:f.env,params:{round:round.id,slug:body.slug},request:new Request(url)});
  assert.equal(response.status,200);
  const html=await response.text();
  assert.match(html,/class="crown-photo"[^>]*alt="Contest portrait of Contestant"/);
  assert.match(html,/<h1>Contestant<\/h1>/);
  const expected="/crown?round="+round.id+"&amp;entry="+body.slug+"&amp;votes=2"+(invite?"&amp;agentInvite=fyl-connect":"")+"#votes";
  assert.ok(html.includes('class="vote-cta" href="'+expected+'">Vote for Contestant'));
 }
 assert.equal(f.requests(),0,"no checkout is initiated by opening a voting link");
});

function refreshFixture(f){
 const migration=readFileSync(new URL("../database/staged/crown-direct-payment-refresh.sql",import.meta.url),"utf8");f.raw.exec(migration);f.raw.exec(migration);
 const data={reference:ref,id:12345,status:"success",domain:"live",currency:"NGN",integration:2159180,amount:10000,fees:100,paid_at:new Date(paid).toISOString()};
 let verifications=0;
 const recover=(overrides={})=>refreshDirectCrownOrder({env:f.env,origin:CROWN_ORIGIN,reference:ref,memberId:buyer.id,now:verified,fetcher:async(url,request)=>{verifications++;assert.equal(url,"https://api.paystack.co/transaction/verify/"+ref);assert.equal(request.method,"GET");return Response.json({status:true,data:{...data,...overrides.provider}})},...overrides});
 return {recover,verifications:()=>verifications};
}
test("buyer-bound missed webhook recovery verifies the exact transaction independently, once",async t=>{
 const f=fixture(t);await f.open();const r=refreshFixture(f);
 await assert.rejects(r.recover({memberId:"wrong"}),/unavailable in this browser/);
 await assert.rejects(r.recover({memberId:null,guestId:"guest:"+"a".repeat(64)}),/unavailable in this browser/);
 await assert.rejects(r.recover({reference:"arbitrary-ref"}),/unavailable in this browser/);
 assert.equal(r.verifications(),0);
 assert.deepEqual(await r.recover(),{state:"success",confirmed:true});assert.equal(f.order().paid_ms,paid);assert.equal(await f.tally(),2);
 assert.deepEqual(await r.recover(),{state:"success",confirmed:true});assert.equal(r.verifications(),1);
 await f.capture();assert.equal(await f.tally(),2);assert.equal(f.order().version,1);
 assert.equal(f.raw.prepare("SELECT transaction_id FROM crown_direct_checkout").get().transaction_id,"12345");
});
test("unverified, forged amount, merchant mismatch, provider error and cooldown never count votes",async t=>{
 const f=fixture(t);await f.open();const r=refreshFixture(f);
 const pending=await r.recover({provider:{status:"pending"}});assert.deepEqual(pending,{state:"pending",confirmed:false});
 assert.deepEqual(await r.recover(),{state:"pending",confirmed:false,throttled:true});assert.equal(r.verifications(),1);
 await assert.rejects(r.recover({now:verified+60000,provider:{amount:5000}}),/independently confirmed/);
 await assert.rejects(r.recover({now:verified+120000,provider:{integration:999}}),/independently confirmed/);
 await assert.rejects(r.recover({now:verified+180000,provider:{reference:"crown-direct-wrong"}}),/independently confirmed/);
 await assert.rejects(r.recover({now:verified+240000,provider:{currency:"USD"}}),/independently confirmed/);
 await assert.rejects(r.recover({now:verified+300000,fetcher:async()=>{throw Error("provider unavailable")}}),/Checkout service unavailable/);
 assert.equal(f.order().state,"pending");assert.equal(f.order().provider_verified_ms,null);assert.equal(await f.tally(),0);
 assert.deepEqual(await r.recover({now:verified+360000}),{state:"success",confirmed:true});assert.equal(await f.tally(),2);
});
test("late captured payment and signed dispute stay held; buyer recovery cannot override",async t=>{
 const f=fixture(t);await f.open();const r=refreshFixture(f);
 const late=await r.recover({provider:{paid_at:new Date(round.closes_ms+1000).toISOString()}});
 assert.equal(late.state,"review");assert.equal(late.confirmed,false);assert.equal(await f.tally(),0);
 const held=fixture(t);await held.open();const h=refreshFixture(held);
 await receiveCrownPaystackEvent({env:held.env,now:verified,event:{event:"charge.dispute.create",data:{transaction:{reference:ref,id:12345}}}});
 assert.deepEqual(await h.recover(),{state:"review",confirmed:false});assert.equal(h.verifications(),0);assert.equal(await held.tally(),0);
});
test("buyer recovery racing signed webhook cannot count the same capture twice",async t=>{
 const f=fixture(t);await f.open();const r=refreshFixture(f);
 const results=await Promise.all([r.recover(),f.capture()]);
 assert.equal(results[0].confirmed,true);assert.equal(results[1],true);
 assert.equal(await f.tally(),2);assert.equal(f.order().version,1);
});
test("guest recovery HTTP endpoint requires exact secure buyer cookie and same origin",async t=>{
 const f=fixture(t);refreshFixture(f);
 const {guestBuyer}=await import("../functions/_lib/crown-guest-buyer.js");
 const req=new Request(CROWN_ORIGIN+"/api/crown-payment-status");
 const guest=await guestBuyer(req,true),cookie=guest.cookie.split(";")[0];
 await f.open({member:null,guestId:guest.id});
 const {onRequestPost,onRequestGet}=await import("../functions/api/crown-payment-status.js");
 let calls=0;t.mock.method(globalThis,"fetch",async(url,options)=>{calls++;assert.equal(url,"https://api.paystack.co/transaction/verify/"+ref);assert.equal(options.method,"GET");return Response.json({status:true,data:{reference:ref,id:12345,status:"success",domain:"live",currency:"NGN",amount:10000,fees:100,paid_at:new Date(paid).toISOString()}})});
 t.mock.method(Date,"now",()=>verified);
 const send=(c,origin=CROWN_ORIGIN)=>onRequestPost({env:f.env,request:new Request(CROWN_ORIGIN+"/api/crown-payment-status",{method:"POST",headers:{origin,"content-type":"application/json",...(c?{cookie:c}:{})},body:JSON.stringify({reference:ref})})});
 assert.equal(onRequestGet().status,405);assert.equal((await send(cookie,"https://elsewhere.example")).status,403);
 assert.equal((await send("")).status,403);assert.equal((await send(cookie+"; "+cookie)).status,403);
 assert.equal(calls,0);const result=await send(cookie);assert.equal(result.status,200);assert.equal((await result.json()).confirmed,true);assert.equal(calls,1);assert.equal(await f.tally(),2);
});
