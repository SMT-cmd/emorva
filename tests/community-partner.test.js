import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {binding} from './helpers/d1-sqlite.js';
import {community} from '../functions/_lib/community.js';
import {tickPartner,partnerPayload,fylSignup,fylCrown} from '../functions/_lib/community-partner.js';
import {schedule} from '../functions/_lib/community-plan.js';
const now=Date.parse('2026-12-31T15:00:00Z'),settings={paused:0,weekly:1,night:1,crown:1};
const group=-1004455;
function fixture(t){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 for(const f of ['schema.sql','staged/agent-credit-ledger.sql','staged/agent-applications.sql','staged/website-topups.sql','staged/agent-onboarding-aliases.sql','staged/agent-signup-provenance.sql','staged/agent-public-slugs.sql','staged/agent-recruitment-clearances.sql','staged/email-web-session.sql','staged/telegram-channel-welcome.sql','staged/telegram-agent-assistant.sql','staged/community.sql','staged/community-partner.sql','staged/community-crown-partner-slots.sql'])db.exec(readFileSync('database/'+f,'utf8'));
 db.exec(`INSERT INTO members(id,status,adult_assurance_status,telegram_user_id) VALUES ('founder','active','passed','77'),('fyl','pending','unverified','101'),('member','active','passed','1'); INSERT INTO staged_founder_roles(member_id) VALUES('founder'); INSERT INTO staged_agent_applications(member_id,display_name) VALUES('fyl','FYL CONNECT'); UPDATE staged_agent_applications SET state='approved',referral_code='fixture-referral-fyl-001',decided_by='founder',decided_at=datetime('now') WHERE member_id='fyl'; INSERT INTO staged_telegram_channel_welcome(key,chat_id,enabled) VALUES('main','-100123',1); INSERT INTO staged_telegram_agent_assistant(agent_id,chat_id,owner_telegram_id,revision) VALUES('fyl','${group}','101',2); INSERT INTO community_partner(agent_id,chat_id,revision,slug,enabled,activated_at) VALUES('fyl','${group}',2,'fyl-connect',1,1); UPDATE community_controls SET paused=0,weekly=1,night=1,crown=1; INSERT INTO community_partner_log(agent_id,slot,chat_id,at,state,mid) VALUES('fyl','fyl-launch-guide-v1','${group}',1,'sent',10); CREATE TABLE age_alert_destinations(founder_id,chat,confirmed); INSERT INTO age_alert_destinations VALUES('founder','77',1);`);
 const env={DB:binding(db),WEBSITE_AGENT_WORKSPACE_ENABLED:'true',TELEGRAM_BOT_TOKEN:'fixture',TELEGRAM_WEBHOOK_SECRET:'fixture-secret',EMORVA_AGENT_RELEASE_CONFIG:JSON.stringify({AGENT_SIGNUP_PROVENANCE_SCHEMA:'ready',AGENT_SIGNUP_PROVENANCE:'approved',AGENT_PUBLIC_SLUG_SCHEMA:'ready',AGENT_PUBLIC_PAGES:'approved',EMORVA_TELEGRAM_AGENT_ASSISTANT_SCHEMA:'ready',EMORVA_TELEGRAM_AGENT_ASSISTANT:'approved'})};
 const calls=[];let admin=true,fail=false;
 const transport=async(url,opt)=>{const method=url.split('/').at(-1),body=JSON.parse(opt.body);calls.push({method,body});if(method==='getMe')return Response.json({ok:true,result:{id:500,is_bot:true,username:'EmorvaBot'}});if(method==='getChat')return Response.json({ok:true,result:{id:body.chat_id,type:'supergroup',title:'FYL CONNECT 💛'}});if(method==='getChatMember')return Response.json({ok:true,result:{user:{id:body.user_id},status:admin?'administrator':'member'}});if(fail&&body.chat_id===group&&method.startsWith('send'))throw Error('ambiguous');return Response.json({ok:true,result:{chat:{id:body.chat_id},message_id:method==='editMessageText'?body.message_id:calls.length}})};
 t.mock.method(globalThis,'fetch',transport);
 t.mock.method(Date,'now',()=>now);
 const dm=(id,text,reply_to_message)=>community(env,{message:{from:{id},chat:{type:'private',id},text,reply_to_message}});
 const click=(id,data)=>community(env,{callback_query:{id:'click',from:{id},message:{chat:{id,type:'private'}},data:'cr:'+data}});
 const draft=async()=>{await dm(1,'/start fyl_request');await click(1,'topic:friends');await dm(1,'Looking for someone who loves books.',{from:{is_bot:true},text:calls.at(-1).body.text});return db.prepare('SELECT * FROM community_cards').get()};
 const publish=id=>{db.prepare("UPDATE community_cards SET state='live',mid=800 WHERE id=?").run(id);db.prepare("INSERT INTO community_log(slot,at,state,mid,post) VALUES(?,?,'sent',800,?)").run(schedule(now,settings).key,now/1000,id)};
 return {db,env,calls,transport,dm,click,draft,publish,setAdmin:v=>admin=v,setFail:v=>fail=v,groupSends:()=>calls.filter(c=>c.body.chat_id===group&&c.method.startsWith('send'))};
}
test('all public partner CTAs are scoped to FYL; a new Telegram user gets the actual FYL referral signup',async t=>{
 const f=fixture(t);await f.dm(200,'/start fyl_request');assert.equal(f.calls.at(-1).body.reply_markup.inline_keyboard[0][0].url,fylSignup);
 await f.dm(200,'/start fyl_interest_00000000-0000-0000-0000-000000000000');assert.equal(f.calls.at(-1).body.reply_markup.inline_keyboard[0][0].url,fylSignup);
 for(const type of ['guide','invite','weekly','open','close','contestant','crown','request','spotlight','night']){
  const slot={...schedule(now,settings),type,title:'Weekly',prompt:'Prompt'};
  const payload=partnerPayload(slot,now,{state:'posted',post:'votes:round:5'},{kind:type,id:'00000000-0000-0000-0000-000000000000',topic:'friends',body:'Looking for someone who loves books.'},'fixture');
  assert.ok(payload,type);for(const row of payload[1].reply_markup.inline_keyboard)for(const b of row)assert.ok(b.url===fylSignup||b.url===fylCrown||b.url===fylCrown+'#leaderboard'||b.url.startsWith('https://t.me/EmorvaBot?start=fyl_'),b.url);
 }
});
test('explicit both-channel consent, normal main-only default, independent delivery and withdrawal',async t=>{
 const f=fixture(t),c=await f.draft();assert.ok(f.calls.at(-1).body.reply_markup.inline_keyboard.some(r=>r[0].callback_data==='cr:submitboth:'+c.id));
 await f.click(1,'submitboth:'+c.id);assert.equal(f.db.prepare('SELECT state FROM community_cards').get().state,'review');assert.equal(f.db.prepare('SELECT chat_id FROM community_partner_consent').get().chat_id,String(group));
 await f.click(77,'approve:'+c.id);f.publish(c.id);
 await tickPartner(f.env,now,f.transport);await tickPartner(f.env,now,f.transport);
 assert.equal(f.groupSends().length,1);assert.match(f.groupSends()[0].body.text,/loves books/);assert.equal(f.db.prepare('SELECT state FROM community_partner_log WHERE card IS NOT NULL').get().state,'sent');
 await f.click(1,'withdraw:'+c.id);assert.equal(f.db.prepare('SELECT removed FROM community_partner_log WHERE card IS NOT NULL').get().removed,1);assert.ok(f.calls.some(c=>c.method==='deleteMessage'&&c.body.chat_id===group));
});
test('main-only or old consent is never mirrored; no admin, changed binding or ambiguous delivery never reposts',async t=>{
 const f=fixture(t),c=await f.draft();await f.click(1,'submit:'+c.id);await f.click(77,'approve:'+c.id);f.publish(c.id);
 await tickPartner(f.env,now,f.transport);assert.equal(f.groupSends().length,0);assert.equal(f.db.prepare('SELECT count(*) n FROM community_partner_consent').get().n,0);
 // Explicit fixture consent then authority revoked.
 f.db.prepare('INSERT INTO community_partner_consent VALUES(?,?,?,unixepoch())').run(c.id,'fyl',String(group));f.setAdmin(false);
 await tickPartner(f.env,now,f.transport);assert.equal(f.groupSends().length,0);f.setAdmin(true);
 f.db.exec("UPDATE staged_telegram_agent_assistant SET revision=3 WHERE agent_id='fyl'");await tickPartner(f.env,now,f.transport);assert.equal(f.groupSends().length,0);
 f.db.exec("UPDATE staged_telegram_agent_assistant SET revision=2 WHERE agent_id='fyl'");f.setFail(true);await tickPartner(f.env,now,f.transport);await tickPartner(f.env,now,f.transport);
 assert.equal(f.groupSends().length,1);assert.equal(f.db.prepare('SELECT state FROM community_partner_log WHERE card IS NOT NULL').get().state,'check');
});

test("central activation posts one attributed setup guide without owner enable",async t=>{const f=fixture(t);f.db.exec("DELETE FROM community_partner_log");await tickPartner(f.env,now,f.transport);await tickPartner(f.env,now,f.transport);assert.equal(f.groupSends().length,1);assert.match(f.groupSends()[0].body.text,/FYL Connect × Emorva/);assert.equal(f.db.prepare("SELECT enabled FROM staged_telegram_agent_assistant").get().enabled,0);});

test('exact paired Crown events: main-only generic, second consented portrait, no replay and in-place consent edit',async t=>{
 const f=fixture(t);let when=Date.parse('2026-12-31T13:00:00Z');t.mock.method(Date,'now',()=>when);
 const seed=(slug)=>{const slot=schedule(when,settings).key;f.db.prepare("INSERT INTO community_log(slot,at,state) VALUES(?,?,'posted')").run(slot,when/1000);f.db.prepare("INSERT INTO community_crown_slots VALUES(?,'winter',?)").run(slot,slug);return slot;};
 const first=seed('first');let consent=false;
 const load=async(e,event,chatId)=>{assert.equal(chatId,String(group));return event.slug==='second'?{identified:true,name:'Second Lady',voteOpen:true}:consent?{identified:true,name:'First Lady',voteOpen:true}:null};
 await tickPartner(f.env,when,f.transport,load);await tickPartner(f.env,when,f.transport,load);assert.equal(f.groupSends().length,1);assert.doesNotMatch(f.groupSends()[0].body.text,/First Lady|Second Lady/);
 const firstReceipt=f.db.prepare('SELECT mid FROM community_partner_log WHERE slot=?').get(first).mid;
 when+=600000;const second=seed('second');await tickPartner(f.env,when,f.transport,load);await tickPartner(f.env,when,f.transport,load);assert.equal(f.groupSends().length,2);
 assert.match(f.groupSends()[1].body.text,/Meet Second Lady/);assert.doesNotMatch(f.groupSends()[1].body.text,/First Lady/);assert.equal(f.groupSends()[1].body.link_preview_options.url,'https://emorva.afrinethub.com.ng/vote/winter/second?agentInvite=fyl-connect');
 assert.equal(f.db.prepare('SELECT display_state FROM community_partner_crown_posts WHERE slot=?').get(second).display_state,'identified');
 // Fresh explicit first-entry consent queues a single edit, not a new post.
 consent=true;f.db.prepare("UPDATE community_partner_crown_posts SET edit_version=1 WHERE slot=?").run(first);await tickPartner(f.env,when,f.transport,load);await tickPartner(f.env,when,f.transport,load);
 let edits=f.calls.filter(c=>c.method==='editMessageText');assert.equal(edits.length,1);assert.equal(edits[0].body.message_id,firstReceipt);assert.match(edits[0].body.text,/Meet First Lady/);assert.equal(f.groupSends().length,2);
 // Revocation removes the identity from the exact prior message.
 consent=false;f.db.prepare("UPDATE community_partner_crown_posts SET edit_version=2 WHERE slot=?").run(first);await tickPartner(f.env,when,f.transport,load);edits=f.calls.filter(c=>c.method==='editMessageText');assert.equal(edits.length,2);assert.doesNotMatch(edits[1].body.text,/First Lady/);assert.equal(edits[1].body.link_preview_options.is_disabled,true);
});

test("morning Crown receipt mirrors exact current FYL-consented event once, safely skips old/unknown events",async t=>{
 const f=fixture(t),when=Date.parse("2027-01-02T08:30:00+01:00");t.mock.method(Date,"now",()=>when);
 const seed=(slot,slug,state="posted")=>{f.db.prepare("INSERT INTO community_log(slot,at,state) VALUES(?,?,?)").run(slot,when/1000,state);f.db.prepare("INSERT INTO community_crown_slots VALUES(?,'morning-round',?)").run(slot,slug);};
 seed("2027-01-02:contestant:0","legacy");seed("crown-now:morning-round:uncertain","uncertain","unconfirmed");seed("crown-now:morning-round:withdrawn","withdrawn");seed("crown-now:morning-round:ready","ready");
 const approved=async(e,event)=>event.slug==="ready"||event.slug==="second";
 const load=async(e,event,chatId)=>{assert.equal(chatId,String(group));return event.slug==="ready"?{identified:true,name:"Morning Lady",voteOpen:true}:null;};
 f.setAdmin(false);await tickPartner(f.env,when,f.transport,load,approved);assert.equal(f.groupSends().length,0);
 f.setAdmin(true);await tickPartner(f.env,when,f.transport,load,approved);await tickPartner(f.env,when,f.transport,load,approved);
 assert.equal(f.groupSends().length,1);assert.match(f.groupSends()[0].body.text,/Morning Lady/);
 assert.equal(f.groupSends()[0].body.link_preview_options.url,"https://emorva.afrinethub.com.ng/vote/morning-round/ready?agentInvite=fyl-connect");
 assert.equal(f.db.prepare("SELECT count(*) n FROM community_partner_crown_posts WHERE slug='ready'").get().n,1);
 seed("crown-now:morning-round:second","second");f.setFail(true);
 await tickPartner(f.env,when,f.transport,load,approved);await tickPartner(f.env,when,f.transport,load,approved);
 assert.equal(f.groupSends().length,2);assert.equal(f.db.prepare("SELECT state FROM community_partner_log WHERE slot='crown-now:morning-round:second'").get().state,"check");
 assert.equal(f.db.prepare("SELECT count(*) n FROM community_partner_crown_posts WHERE slug IN ('legacy','uncertain','withdrawn')").get().n,0);
});
