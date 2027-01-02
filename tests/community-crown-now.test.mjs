import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {binding} from "./helpers/d1-sqlite.js";
import {loadFylMainApproved} from "../functions/_lib/crown-fyl-delivery.js";
import {tick,tickCrownNow} from "../functions/_lib/community-scheduler.js";
import {createCrownSchedule} from "../functions/_lib/crown-onboarding-schedule.js";
const open=Date.parse("2027-01-01T00:00:00+01:00"),close=open+6*86400000,morning=Date.parse("2027-01-02T08:25:00+01:00"),rid="fixture-round";
const rules=[
 "Contestant onboarding opens: "+new Date(open).toISOString()+".",
 "Entries and voting close: "+new Date(close).toISOString()+" (exclusive).",
 "Voting start will be announced separately after at least 72 hours of free onboarding. Registration remains open through closing.",
 "Voting price: NGN 50.00 per vote; 2 to 1,000 whole votes per checkout.",
 "Contest qualification: 1500 confirmed on-time votes.",
 "Organizer-funded fixed prize: NGN 100000.00."
].join("\n"),digest=createHash("sha256").update(rules).digest("hex");
async function fixture(t){
 const db=new DatabaseSync(":memory:"),crown=new DatabaseSync(":memory:");t.after(()=>{db.close();crown.close()});
 db.exec(readFileSync(new URL("../database/schema.sql",import.meta.url),"utf8"));
 db.exec("ALTER TABLE member_profiles ADD COLUMN gender TEXT; CREATE TABLE age_alert_destinations(founder_id,chat,confirmed); CREATE TABLE staged_founder_roles(member_id TEXT PRIMARY KEY);");
 const migrate=(raw,file)=>raw.exec(readFileSync(new URL("../database/staged/"+file,import.meta.url),"utf8"));
 for(const file of ["community.sql","community-crown-partner-slots.sql","telegram-channel-welcome.sql"])migrate(db,file);
 for(const file of ["crown-build-wave-live.sql","crown-direct-paystack.sql","crown-onboarding-schedule.sql","crown-channel-announcements.sql"])migrate(crown,file);
 db.exec("UPDATE community_controls SET paused=0; INSERT OR REPLACE INTO staged_telegram_channel_welcome(key,chat_id,enabled) VALUES('main','-10012345',1)");
 const env={DB:binding(db),CROWN_BUILD_WAVE_DB:binding(crown),TELEGRAM_BOT_TOKEN:"fixture-not-real",CROWN_CHANNEL_ANNOUNCEMENTS:"approved",CROWN_PAYMENT_ROUTE:"paystack-direct",CROWN_SCHEDULE_SCHEMA:"ready",CROWN_SCHEDULE_ENABLED:"approved",CROWN_SCHEDULED_ROUND_ID:rid,CROWN_SCHEDULED_RULES_SHA256:digest,CROWN_SCHEDULED_OWNER_RULES:"approved",CROWN_SCHEDULED_PRIZE_FUNDED:"approved",CROWN_SCHEDULED_PAID_PROVIDER_APPROVAL:"approved",EMORVA_PAYSTACK_MERCHANT_ID:"2159180",EMORVA_PAYSTACK_SECRET_KEY:"sk_live_fixture-only-never-real-payment",EMORVA_PAYSTACK_ENABLED:"approved",CROWN_DIRECT_PAYSTACK_SCHEMA:"ready",CROWN_DIRECT_PAYSTACK_PUBLIC:"approved",CROWN_DIRECT_PAYSTACK_OWNER_RULES:"approved",CROWN_DIRECT_PAYSTACK_PRIZE_FUNDED:"approved",CROWN_DIRECT_PAYSTACK_COLLECTION:"approved",CROWN_DIRECT_PAYSTACK_PROVIDER_APPROVAL:"approved",CROWN_DIRECT_PAYSTACK_RISK_OPERATIONS:"approved",CROWN_DIRECT_PAYSTACK_EMAIL_SECRET:"fixture-email-secret-never-real-12345"};
 await createCrownSchedule({db:env.CROWN_BUILD_WAVE_DB,env,actor:"founder",body:{id:rid,opensMs:open,closesMs:close,rules,confirmSchedule:true},now:open-1000});
 const seed=(slug,{approved=true,consented=true}={})=>{
  db.prepare("INSERT INTO members(id,status,adult_assurance_status) VALUES(?,'active','passed')").run(slug);
  db.prepare("INSERT INTO member_profiles(member_id,gender,age_years) VALUES(?,'female',25)").run(slug);
  crown.prepare("INSERT INTO crown_entries VALUES(?,?,?,?,?,?,?,NULL)").run(rid,slug,slug,"Fixture Contestant",slug+".jpg",open,approved?open+100:null);
  crown.prepare("INSERT INTO crown_direct_entry_consents VALUES(?,?,?,?)").run(rid,slug,digest,open);
  if(consented)crown.prepare("INSERT INTO crown_channel_announcement_consents VALUES(?,?,?,?)").run(rid,slug,open,"telegram-portrait-v1");
  db.prepare("INSERT INTO community_crown(round,slug,created) VALUES(?,?,?)").run(rid,slug,morning/1000-1000);
 };
 const sends=[];let ambiguous=false,admin=true;
 t.mock.method(globalThis,"fetch",async(url,opts)=>{
  const m=url.split("/").at(-1),body=JSON.parse(opts.body);
  if(m==="getMe")return Response.json({ok:true,result:{id:88,is_bot:true,username:"EmorvaBot"}});
  if(m==="getChat")return Response.json({ok:true,result:{id:-10012345,type:"channel",username:"Emorva"}});
  if(m==="getChatMember")return Response.json({ok:true,result:{status:admin?"administrator":"member",can_post_messages:admin}});
  assert.equal(m,"sendMessage");sends.push(body);if(ambiguous)throw Error("synthetic timeout");
  return Response.json({ok:true,result:{chat:{id:-10012345,type:"channel",username:"Emorva"},message_id:100+sends.length}});
 });
 return {db,crown,env,seed,sends,fail:()=>{ambiguous=true},setAdmin:v=>{admin=v}};
}
test("real morning community clock drains one approved Crown entry per paced tick, three per WAT day",async t=>{
 const f=await fixture(t);for(const id of ["a","b","c","d"])f.seed(id);
 await tick(f.env,morning);await tick(f.env,morning);assert.equal(f.sends.length,1);
 await tick(f.env,morning+300000);await tick(f.env,morning+600000);await tick(f.env,morning+900000);
 assert.equal(f.sends.length,3);assert.equal(f.db.prepare("SELECT count(*) n FROM community_crown_slots").get().n,3);assert.equal(f.db.prepare("SELECT count(*) n FROM community_crown WHERE state='queued'").get().n,1);
 assert.equal(f.crown.prepare("SELECT count(*) n FROM crown_channel_announcements WHERE message_id IS NOT NULL").get().n,3);
 assert.equal(f.db.prepare("SELECT count(*) n FROM community_log WHERE state='posted' AND slot LIKE 'crown-now:%'").get().n,3);
 for(const body of f.sends)assert.match(body.text,/EMORVA CROWN/);
 assert.equal(await loadFylMainApproved(f.env,{round:rid,slug:"a"},morning+600000),true);
 assert.equal(await loadFylMainApproved(f.env,{round:rid,slug:"d"},morning+600000),false);
 f.crown.prepare("UPDATE crown_entries SET withdrawn_ms=? WHERE slug='a'").run(morning+600000);
 assert.equal(await loadFylMainApproved(f.env,{round:rid,slug:"a"},morning+600000),false);
});
test("pause, pace, existing afternoon count, previously confirmed or ambiguous never send twice",async t=>{
 const f=await fixture(t);f.seed("old");f.seed("pending",{approved:false});f.seed("new");
 f.crown.prepare("INSERT INTO crown_channel_announcements(round_id,slug,attempted_ms,confirmed_ms,message_id) VALUES(?,?,?,?,?)").run(rid,"old",open,open,88);
 // Older exact receipt is not a new partner event.
 f.db.prepare("UPDATE community_crown SET created=? WHERE slug='old'").run(morning/1000-2000);
 await tickCrownNow(f.env,morning);assert.equal(f.sends.length,0);assert.equal(f.db.prepare("SELECT count(*) n FROM community_crown_slots").get().n,0);
 f.db.exec("UPDATE community_controls SET paused=1");await tickCrownNow(f.env,morning+300000);assert.equal(f.sends.length,0);
 f.db.exec("UPDATE community_controls SET paused=0");f.db.prepare("UPDATE community_crown SET created=? WHERE slug='pending'").run(morning/1000-2000);
 await tickCrownNow(f.env,morning+300000);assert.equal(f.sends.length,0);
 f.fail();await tickCrownNow(f.env,morning+600000);await tickCrownNow(f.env,morning+900000);assert.equal(f.sends.length,1);
 assert.equal(f.db.prepare("SELECT state FROM community_crown WHERE slug='new'").get().state,"unconfirmed");
});

test("morning notices share existing daily cap and pacing; definitely unsent preflight can recover",async t=>{
 const f=await fixture(t);for(const slug of ["a","b","c"])f.seed(slug);
 f.db.prepare("INSERT INTO community_log(slot,at,state) VALUES('2027-01-02:contestant:0',?,'posted')").run(morning/1000-600);
 f.db.prepare("INSERT INTO community_log(slot,at,state) VALUES('2027-01-02:invite:0',?,'sent')").run(morning/1000-60);
 assert.equal(await tickCrownNow(f.env,morning),"paced");assert.equal(f.sends.length,0);
 f.setAdmin(false);assert.equal(await tickCrownNow(f.env,morning+300000),"unavailable");assert.equal(f.sends.length,0);
 f.setAdmin(true);assert.equal(await tickCrownNow(f.env,morning+600000),"posted");assert.equal(await tickCrownNow(f.env,morning+900000),"posted");
 assert.equal(await tickCrownNow(f.env,morning+1200000),"paced");assert.equal(f.sends.length,2);
});
