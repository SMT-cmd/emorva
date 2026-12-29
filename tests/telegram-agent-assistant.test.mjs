import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {engagementPost,endpoint} from '../functions/_lib/telegram-engagement-operator.js';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {binding} from './helpers/d1-sqlite.js';
import {historicalGuideInvites,historicalGuideInviteStatus,recordHistoricalGuideStop,recoverHistoricalGuideInvites,historicalGuideRecoveryStatus,historicalGuideNoTransportIncident} from '../functions/_lib/telegram-historical-guide-invite.js';
import {onRequestPost as webhook} from '../functions/api/telegram/webhook.js';
import {agentAssistantEnabled,handleAgentAssistantMessage,handleAgentAssistantJoin,invitationLinks,flushAgentCheckins,agentCheckinStatus} from '../functions/_lib/telegram-agent-assistant.js';
const now=Date.parse('2026-12-29T09:00:00Z'),HOUR=3600000,chat={id:-1009876543210,type:'supergroup',username:'fixturegroup'};
function fixture(t){
 const raw=new DatabaseSync(':memory:');t.after(()=>raw.close());
 for(const f of ['schema.sql','staged/agent-credit-ledger.sql','staged/agent-applications.sql','staged/website-topups.sql','staged/agent-onboarding-aliases.sql','staged/agent-signup-provenance.sql','staged/agent-public-slugs.sql','staged/agent-recruitment-clearances.sql','staged/email-web-session.sql','staged/telegram-channel-welcome.sql','staged/telegram-agent-assistant.sql'])raw.exec(readFileSync(new URL('../database/'+f,import.meta.url),'utf8'));
 raw.exec("INSERT INTO members(id,status) VALUES ('founder','active'); INSERT INTO staged_founder_roles(member_id) VALUES('founder'); INSERT INTO staged_telegram_channel_welcome(key,chat_id,enabled) VALUES('main','-100123',1)");
 for(const [id,tg,name] of [['agent-a','101','North Connect'],['agent-b','102','South Connect'],['unapproved','103','Unapproved']]){
  raw.prepare("INSERT INTO members(id,status,adult_assurance_status,telegram_user_id) VALUES (?,'pending','unverified',?)").run(id,tg);raw.prepare('INSERT INTO staged_agent_applications(member_id,display_name) VALUES (?,?)').run(id,name);
  if(id!=='unapproved')raw.prepare("UPDATE staged_agent_applications SET state='approved',referral_code=?,decided_by='founder',decided_at=datetime('now') WHERE member_id=?").run('fixture-referral-'+id,id);
 }
 raw.exec("INSERT INTO members(id,status,adult_assurance_status) VALUES('signup-a','active','passed'),('signup-b','active','passed'); INSERT INTO agent_signup_provenance(member_id,agent_id,consent_version,source) VALUES('signup-a','agent-a',1,'verified_email_signup'),('signup-b','agent-b',1,'verified_email_signup')");
 const env={DB:binding(raw),WEBSITE_AGENT_WORKSPACE_ENABLED:'true',TELEGRAM_BOT_TOKEN:'fixture',TELEGRAM_WEBHOOK_SECRET:'fixture-secret',EMORVA_AGENT_RELEASE_CONFIG:JSON.stringify({AGENT_SIGNUP_PROVENANCE_SCHEMA:'ready',AGENT_SIGNUP_PROVENANCE:'approved',AGENT_PUBLIC_SLUG_SCHEMA:'ready',AGENT_PUBLIC_PAGES:'approved',EMORVA_TELEGRAM_AGENT_ASSISTANT_SCHEMA:'ready',EMORVA_TELEGRAM_AGENT_ASSISTANT:'approved'})};
 const calls=[];let botAdmin=true,agentAdmin=true,failSend=false,currentChat=chat;
 const transport=async(url,opt)=>{
  const method=url.split('/').at(-1),body=JSON.parse(opt.body);calls.push({method,body});let result;
  if(method==='getMe')result={id:500,is_bot:true,username:'EmorvaBot'};
  else if(method==='getChat')result={...currentChat,id:body.chat_id};
  else if(method==='getChatMember')result={user:{id:body.user_id},status:(body.user_id===500?botAdmin:agentAdmin)?'administrator':'member',can_post_messages:true};
  else if(method==='answerCallbackQuery')result=true;
  else if(method==='sendMessage'){if(body.chat_id<0&&failSend)throw Error('timeout');result={chat:{id:body.chat_id},message_id:calls.length};}
  else assert.fail('Unexpected operation '+method);
  return Response.json({ok:true,result});
 };
 let mid=0;const message=(user,text,extra={})=>({chat:{id:user,type:'private'},from:{id:user,is_bot:false},message_id:++mid,date:Math.floor(now/1000),text,...extra});
 const msg=(user,text,at=now,extra={})=>handleAgentAssistantMessage(env,message(user,text,{date:Math.floor(at/1000),...extra}),{now:at,transport});
 const groupSends=()=>calls.filter(c=>c.method==='sendMessage'&&c.body.chat_id<0);
 const connect=async(user=101,at=now,id=chat.id)=>{await msg(user,'/agent setup',at);const button=calls.at(-1).body.reply_markup.keyboard[0][0].request_chat;await msg(user,'',at,{chat_shared:{request_id:button.request_id,chat_id:id}});};
 const join=(id,at=now,c=chat,old='left',next='member',is_bot=false)=>handleAgentAssistantJoin(env,{chat_member:{chat:c,date:Math.floor(at/1000),old_chat_member:{status:old,user:{id,is_bot}},new_chat_member:{status:next,user:{id,is_bot}}}},{now:at,transport});
 return {raw,env,calls,msg,message,transport,connect,join,groupSends,setBotAdmin:v=>botAdmin=v,setAgentAdmin:v=>agentAdmin=v,setFailSend:v=>failSend=v,setChat:v=>currentChat=v};
}
test('flag default off, private verified agent only, existing link pair without creating identities',async t=>{
 const f=fixture(t);assert.equal(agentAssistantEnabled(f.env),true);assert.equal(agentAssistantEnabled({...f.env,EMORVA_AGENT_RELEASE_CONFIG:'{}'}),false);
 assert.equal(await handleAgentAssistantMessage({...f.env,EMORVA_AGENT_RELEASE_CONFIG:'{}'},f.message(101,'/agent'),{transport:f.transport}),false);assert.equal(f.calls.length,0);
 await f.msg(103,'/agent links');assert.match(f.calls.at(-1).body.text,/approved/);assert.equal(f.calls.at(-1).body.reply_markup.inline_keyboard.length,1);
 await f.msg(101,'/agent links');assert.deepEqual(f.calls.at(-1).body.reply_markup.inline_keyboard.flat().map(b=>b.url),['https://emorva.afrinethub.com.ng/north-connect','https://emorva.afrinethub.com.ng/north-connect/crown']);
 await f.msg(102,'/agent links');assert.match(f.calls.at(-1).body.reply_markup.inline_keyboard[0][0].url,/south-connect$/);
 await f.msg(101,'/agent status');assert.match(f.calls.at(-1).body.text,/Proven signup-link registrations: 1/);assert.doesNotMatch(f.calls.at(-1).body.text,/signup-a|signup-b|agent-b/);
 assert.deepEqual(invitationLinks({state:'ready',alias:'abcdef12'}),{match:'https://emorva.afrinethub.com.ng/a/abcdef12',crown:'https://emorva.afrinethub.com.ng/a/abcdef12/crown'});assert.equal(invitationLinks({state:'missing-link'}),null);
 await f.msg(101,'/agent setup',now,{chat:{id:-10,type:'group'}});assert.equal(f.raw.prepare('SELECT count(*) n FROM staged_telegram_agent_assistant').get().n,0);
});
test('explicit own verified chat setup, official/other agent exclusion, pending expiry and no post on add',async t=>{
 const f=fixture(t);await f.msg(101,'/agent setup');let request=f.calls.at(-1).body.reply_markup.keyboard[0][0].request_chat;
 await f.msg(101,'',now,{chat_shared:{request_id:request.request_id+2,chat_id:chat.id}});assert.match(f.calls.at(-1).body.text,/fresh/);
 await f.msg(101,'',now+16*60000,{chat_shared:{request_id:request.request_id,chat_id:chat.id}});assert.match(f.calls.at(-1).body.text,/fresh/);
 f.setAgentAdmin(false);await f.connect();assert.match(f.calls.at(-1).body.text,/could not verify/);f.setAgentAdmin(true);
 f.setBotAdmin(false);await f.connect();assert.match(f.calls.at(-1).body.text,/could not verify/);f.setBotAdmin(true);
 f.setChat({...chat,username:'EmorvaCrown'});await f.connect();assert.match(f.calls.at(-1).body.text,/could not verify/);f.setChat(chat);
 await f.connect(101,now,-100123);assert.match(f.calls.at(-1).body.text,/could not verify/);
 await f.connect();assert.match(f.calls.at(-1).body.text,/Automation is OFF/);
 await f.connect(102);assert.match(f.calls.at(-1).body.text,/already connected/);assert.equal(f.raw.prepare('SELECT count(*) n FROM staged_telegram_agent_assistant WHERE chat_id IS NOT NULL').get().n,1);assert.equal(f.groupSends().length,0);
 await f.msg(101,'/agent intro Welcome, friends!');await f.msg(101,'/agent template crown');await f.msg(101,'/agent preview');const preview=f.calls.at(-1).body;assert.match(preview.text,/Welcome, friends/);assert.doesNotMatch(preview.text,/matchmaking/);assert.equal(preview.reply_markup.inline_keyboard.length,1);assert.match(preview.reply_markup.inline_keyboard[0][0].url,/north-connect\/crown$/);
 await f.msg(101,'/agent post');assert.equal(f.groupSends().length,1);assert.equal(f.groupSends()[0].body.chat_id,chat.id);
 await f.msg(101,'/agent post');assert.equal(f.groupSends().length,1);
 await f.msg(101,'/agent status');assert.match(f.calls.at(-1).body.text,/Confirmed bot deliveries: 1/);
 await f.msg(101,'/agent disconnect');await f.msg(101,'/agent post',now+7*HOUR);assert.equal(f.groupSends().length,1);
});
test('opt-in joins use pseudonyms/no DMs, threshold and cooldown; approvals and permissions rechecked',async t=>{
 const f=fixture(t);await f.connect();for(let i=1;i<=18;i++)assert.equal(await f.join(1000+i),false);assert.equal(f.raw.prepare('SELECT count(*) n FROM staged_telegram_agent_joins').get().n,0);
 await f.msg(101,'/agent enable 15');for(let i=1;i<=14;i++)assert.equal(await f.join(1000+i),false);
 assert.equal(await f.join(1001),false);assert.equal(await f.join(2000,now,{...chat,id:-12345}),false);assert.equal(await f.join(2001,now,chat,'left','member',true),false);
 assert.equal(await f.join(1015),true);assert.equal(f.groupSends().length,1);assert.equal(f.raw.prepare('SELECT count(*) n FROM staged_telegram_agent_joins').get().n,15);assert.match(f.raw.prepare('SELECT digest FROM staged_telegram_agent_joins LIMIT 1').get().digest,/^[0-9a-f]{64}$/);
 for(let i=16;i<=35;i++)assert.equal(await f.join(1000+i),false);assert.equal(await f.join(1036,now+6*HOUR),true);assert.equal(f.groupSends().length,2);
 await f.msg(101,'/agent enable 30',now+6*HOUR);for(let i=37;i<=65;i++)assert.equal(await f.join(1000+i,now+30*HOUR),false);
 f.setBotAdmin(false);assert.equal(await f.join(1066,now+30*HOUR),false);assert.equal(f.raw.prepare("SELECT enabled FROM staged_telegram_agent_assistant WHERE agent_id='agent-a'").get().enabled,0);assert.equal(f.groupSends().length,2);
 f.setBotAdmin(true);await f.msg(101,'/agent enable 15',now+30*HOUR);f.raw.exec("UPDATE referral_credit_agents SET state='suspended' WHERE agent_id='agent-a'");assert.equal(await f.join(9999,now+30*HOUR),false);assert.equal(f.raw.prepare("SELECT enabled FROM staged_telegram_agent_assistant WHERE agent_id='agent-a'").get().enabled,0);
});
test('ambiguous manual send claimed once, gate revocation stops future work',async t=>{
 const f=fixture(t);await f.connect();f.setFailSend(true);await f.msg(101,'/agent post');assert.match(f.calls.at(-1).body.text,/could not be confirmed/);assert.equal(f.groupSends().length,1);
 await f.msg(101,'/agent post');assert.equal(f.groupSends().length,1);assert.equal(f.raw.prepare('SELECT count(*) n FROM staged_telegram_agent_delivery WHERE confirmed_ms IS NULL').get().n,1);
 const replay=f.message(101,'/agent post',{date:Math.floor((now+7*HOUR)/1000)});
 await handleAgentAssistantMessage(f.env,replay,{now:now+7*HOUR,transport:f.transport});assert.equal(f.groupSends().length,2);
 await handleAgentAssistantMessage(f.env,replay,{now:now+14*HOUR,transport:f.transport});assert.equal(f.groupSends().length,2);
 await f.msg(101,'/agent status');assert.match(f.calls.at(-1).body.text,/Unconfirmed attempts: 2/);
});
test('native channel picker authorizes only exact selected channel; old enable replay cannot undo stop',async t=>{
 const f=fixture(t);f.setChat({...chat,type:'channel',username:'agentchannel'});
 await f.msg(101,'/agent setup');let request=f.calls.at(-1).body.reply_markup.keyboard[0][0].request_chat;
 await f.msg(101,'',now,{chat_shared:{request_id:request.request_id,chat_id:chat.id}});assert.match(f.calls.at(-1).body.text,/could not verify/);
 await f.msg(101,'/agent setup');request=f.calls.at(-1).body.reply_markup.keyboard[1][0].request_chat;
 await f.msg(101,'',now,{chat_shared:{request_id:request.request_id,chat_id:chat.id}});assert.match(f.calls.at(-1).body.text,/Chat connected/);
 const enable=f.message(101,'/agent enable 15');await handleAgentAssistantMessage(f.env,enable,{now,transport:f.transport});
 await f.msg(101,'/agent stop',now+1000);await handleAgentAssistantMessage(f.env,enable,{now:now+2000,transport:f.transport});
 assert.equal(f.raw.prepare("SELECT enabled FROM staged_telegram_agent_assistant WHERE agent_id='agent-a'").get().enabled,0);assert.equal(f.groupSends().length,0);
});

test('integrated webhook keeps agent and member guide commands, stops and official join routes separate',async t=>{
 const f=fixture(t);t.mock.method(Date,'now',()=>now);t.mock.method(globalThis,'fetch',f.transport);
 f.raw.exec('ALTER TABLE member_profiles ADD COLUMN gender TEXT');
 f.raw.exec(readFileSync(new URL('../database/staged/telegram-member-guide.sql',import.meta.url),'utf8'));
 const submit=(body,secret='fixture-secret')=>webhook({env:f.env,request:new Request('https://example.test/api/telegram/webhook',{method:'POST',headers:{'X-Telegram-Bot-Api-Secret-Token':secret},body:JSON.stringify(body)})});
 const cmd=(user,text,extra={})=>submit({message:f.message(user,text,extra)});
 const callback=(id,data,user=101)=>submit({callback_query:{id,data,from:{id:user,is_bot:false},message:f.message(user,'')}});
 assert.equal((await cmd(101,'/start agent')).status,200);assert.match(f.calls.at(-1).body.text,/Agent assistant/);
 assert.equal((await cmd(101,'/start')).status,200);assert.ok(f.calls.at(-1).body.reply_markup.inline_keyboard.flat().some(b=>b.callback_data==='member-guide:match'));
 await callback('match1','member-guide:match');await callback('remind1','member-guide:remind');
 assert.equal(f.raw.prepare("SELECT count(*) n FROM staged_telegram_member_guides WHERE due_ms IS NOT NULL").get().n,1);
 await cmd(101,'/agent setup');const select=f.calls.at(-1).body.reply_markup.keyboard[0][0].request_chat;
 await cmd(101,'',{chat_shared:{request_id:select.request_id,chat_id:chat.id}});await cmd(101,'/agent enable 15');
 assert.equal(f.raw.prepare("SELECT enabled FROM staged_telegram_agent_assistant WHERE agent_id='agent-a'").get().enabled,1);
 await cmd(101,'/stop');assert.equal(f.raw.prepare("SELECT due_ms FROM staged_telegram_member_guides WHERE chat_id='101'").get().due_ms,null);
 assert.equal(f.raw.prepare("SELECT enabled FROM staged_telegram_agent_assistant WHERE agent_id='agent-a'").get().enabled,1);
 await callback('remind1','member-guide:remind');assert.equal(f.raw.prepare("SELECT due_ms FROM staged_telegram_member_guides WHERE chat_id='101'").get().due_ms,null);
 await callback('remind2','member-guide:remind');assert.notEqual(f.raw.prepare("SELECT due_ms FROM staged_telegram_member_guides WHERE chat_id='101'").get().due_ms,null);
 const event=(group,id)=>({chat_member:{chat:group,date:Math.floor(now/1000),old_chat_member:{status:'left',user:{id,is_bot:false}},new_chat_member:{status:'member',user:{id,is_bot:false}}}});
 await submit(event({id:-100123,type:'channel',username:'Emorva'},3000));
 assert.equal(f.raw.prepare('SELECT count(*) n FROM staged_telegram_channel_welcome_joins').get().n,1);
 assert.equal(f.raw.prepare('SELECT count(*) n FROM staged_telegram_agent_joins').get().n,0);
 await submit(event(chat,4000));assert.equal(f.raw.prepare('SELECT count(*) n FROM staged_telegram_agent_joins').get().n,1);
 assert.equal(f.raw.prepare('SELECT count(*) n FROM staged_telegram_channel_welcome_joins').get().n,1);assert.equal(f.groupSends().length,0);
 await cmd(101,'/agent stop');assert.equal(f.raw.prepare("SELECT enabled FROM staged_telegram_agent_assistant WHERE agent_id='agent-a'").get().enabled,0);
 assert.notEqual(f.raw.prepare("SELECT due_ms FROM staged_telegram_member_guides WHERE chat_id='101'").get().due_ms,null);
});

test('agent check-in requires explicit own private consent, stops with setup/stop, and signed fixed delivery never replays',async t=>{
 const f=fixture(t);f.raw.exec(readFileSync(new URL('../database/staged/telegram-agent-checkin.sql',import.meta.url),'utf8'));
 f.raw.exec(readFileSync(new URL('../database/staged/telegram-channel-engagement.sql',import.meta.url),'utf8'));
 const clock=now+24*HOUR,expiry=1799362800,deliveries=[];
 const transport=async(url,opts)=>{const body=JSON.parse(opts.body);deliveries.push(body);return Response.json({ok:true,result:{chat:{id:body.chat_id,type:'private'},message_id:700}})};
 const {privateKey,publicKey}=generateKeyPairSync('ed25519'),pk=publicKey.export({type:'spki',format:'der'}).subarray(-32).toString('hex');
 const signed=(at=clock,valid=true,action='agent-checkins')=>{const ts=String(Math.floor(at/1000)),proof=valid?sign(null,Buffer.from(['emorva-engagement-v1','POST',endpoint,action,ts].join('\n')),privateKey).toString('hex'):'0'.repeat(128);return engagementPost(new Request(endpoint,{method:'POST',headers:{'x-emorva-engagement-action':action,'x-emorva-engagement-time':ts,'x-emorva-engagement-proof':proof},body:JSON.stringify({chat_id:9999,text:'FORGED'})}),f.env,{publicKey:pk,expiresAt:expiry,now:at,transport})};
 await f.msg(101,'/start agent');assert.match(f.calls.at(-1).body.text,/agent checkin/);assert.equal(f.raw.prepare('SELECT count(*) n FROM staged_telegram_agent_checkins').get().n,0);
 await f.msg(103,'/agent checkin');assert.match(f.calls.at(-1).body.text,/approved/);assert.equal(f.raw.prepare('SELECT count(*) n FROM staged_telegram_agent_checkins').get().n,0);
 await f.msg(101,'/agent checkin',now,{chat:{id:101,type:'group'}});assert.equal(f.raw.prepare('SELECT count(*) n FROM staged_telegram_agent_checkins').get().n,0);
 await f.msg(101,'/agent checkin');assert.match(f.calls.at(-1).body.text,/once in about 24 hours/);
 await f.msg(101,'/agent checkin',now+1000);assert.match(f.calls.at(-1).body.text,/already requested/);
 assert.equal(f.raw.prepare('SELECT due_ms FROM staged_telegram_agent_checkins').get().due_ms,clock);
 await f.msg(102,'/agent checkin');await f.msg(102,'/agent stop');assert.equal(f.raw.prepare("SELECT cancelled_ms FROM staged_telegram_agent_checkins WHERE agent_id='agent-b'").get().cancelled_ms,now);
 await f.msg(102,'/agent checkin');await f.connect(102);assert.equal(f.raw.prepare("SELECT cancelled_ms FROM staged_telegram_agent_checkins WHERE agent_id='agent-b'").get().cancelled_ms,now);
 assert.deepEqual(await (await signed(clock-1)).json(),{attempted:0,delivered:0});assert.equal((await signed(clock,false)).status,403);
 assert.deepEqual(await (await signed()).json(),{attempted:1,delivered:1});assert.equal(deliveries.length,1);assert.equal(deliveries[0].chat_id,101);assert.match(deliveries[0].text,/Hey!.*checking how your Emorva setup/s);assert.doesNotMatch(deliveries[0].text,/FORGED/);assert.equal(deliveries[0].protect_content,true);
 assert.deepEqual(await (await signed(clock+1)).json(),{attempted:0,delivered:0});assert.equal((await signed(expiry*1000)).status,404);
 await f.msg(101,'/agent checkin',clock+1);assert.match(f.calls.at(-1).body.text,/already been sent or attempted/);
 const counts=await agentCheckinStatus(f.env,clock);assert.deepEqual({...counts},{pending:0,attempted:1,delivered:1,unconfirmed:0,cancelled:1});
 assert.deepEqual((await (await signed(clock,true,'status')).json()).agentCheckins,{pending:0,attempted:1,delivered:1,unconfirmed:0,cancelled:1});
});

test('agent check-in is suppressed on revoked/relinked/disabled and ambiguous transport is never replayed',async t=>{
 const f=fixture(t);f.raw.exec(readFileSync(new URL('../database/staged/telegram-agent-checkin.sql',import.meta.url),'utf8'));
 const clock=now+24*HOUR;let sends=0;
 const transport=async()=>{sends++;throw Error('timeout')};
 await f.msg(101,'/agent checkin');await f.msg(102,'/agent checkin');
 f.raw.exec("UPDATE members SET telegram_user_id='202' WHERE id='agent-b'");
 assert.deepEqual(await flushAgentCheckins(f.env,{now:clock,transport}),{attempted:1,delivered:0});assert.equal(sends,1);
 assert.deepEqual(await flushAgentCheckins(f.env,{now:clock+1,transport}),{attempted:0,delivered:0});assert.equal(sends,1);
 await f.msg(202,'/agent checkin',clock+1); // explicit fresh, own linked consent
 assert.equal(f.raw.prepare("SELECT owner_telegram_id FROM staged_telegram_agent_checkins WHERE agent_id='agent-b'").get().owner_telegram_id,'202');
 assert.deepEqual(await flushAgentCheckins({...f.env,EMORVA_AGENT_RELEASE_CONFIG:'{}'},{now:clock+24*HOUR+1,transport}),{attempted:0,delivered:0});assert.equal(sends,1);
 assert.deepEqual(await flushAgentCheckins(f.env,{now:clock+24*HOUR+2,transport}),{attempted:0,delivered:0});assert.equal(sends,1);
});

test('historical guide invites are fixed one-time bounded prior private link evidence, no optional notification opt-in assumption or unsolicited cohort discovery',async t=>{
 const f=fixture(t);f.env.TELEGRAM_MEMBER_NOTIFICATIONS_ENABLED='true';
 for(const migration of ['telegram-account-link.sql','telegram-member-guide.sql','telegram-agent-checkin.sql','telegram-historical-guide-invites.sql','telegram-channel-engagement.sql'])f.raw.exec(readFileSync(new URL('../database/staged/'+migration,import.meta.url),'utf8'));
 const good=Date.parse('2026-12-27T15:25:00Z')/1000,old=Date.parse('2026-12-27T14:34:00Z')/1000,newer=Date.parse('2026-12-29T09:12:00Z')/1000,at=Date.parse('2026-12-29T10:00:00Z');
 let next=0;
 const link=(id,chat,claimed=good,approved=good+1)=>{const i=++next;f.raw.prepare('INSERT INTO staged_telegram_account_links(id,web_member_id,token_hash,expires_at,claimed_telegram_id,claimed_at,approved_at) VALUES(?,?,?,?,?,?,?)').run('link-'+i,id,i.toString(16).padStart(64,'0'),good+60,String(chat),claimed,approved)};
 const member=(id,chat,status='pending',age='unverified')=>f.raw.prepare('INSERT INTO members(id,telegram_user_id,status,adult_assurance_status) VALUES(?,?,?,?)').run(id,String(chat),status,age);
 link('agent-a',101);link('agent-b',102);link('agent-a',101,good+2,good+3); // duplicate proof is one recipient
 for(const [i,id] of ['member-a','member-b','member-c'].entries()){member(id,301+i);link(id,301+i)}
 for(const [id,chat,status,age,claimed,approved] of [
  ['excluded-old',401,'pending','unverified',old,good],['excluded-new',402,'pending','unverified',good,newer],['excluded-reserve',403,'pending','unverified',null,null],['excluded-failed',404,'pending','failed',good,good+1],['excluded-suspended',405,'suspended','unverified',good,good+1],['excluded-active',406,'active','passed',good,good+1],['excluded-relink',407,'pending','unverified',good,good+1],['excluded-guide',408,'pending','unverified',good,good+1],['excluded-stop',409,'pending','unverified',good,good+1],['excluded-action',410,'pending','unverified',good,good+1],['excluded-unlinked',411,'pending','unverified',good,good+1]]){member(id,chat,status,age);link(id,id==='excluded-relink'?999:chat,claimed,approved)}
 f.raw.exec("UPDATE members SET telegram_user_id=NULL WHERE id='excluded-unlinked'; UPDATE members SET telegram_user_id='412' WHERE id='founder'");link('founder',412);link('unapproved',103);
 f.raw.prepare('INSERT INTO staged_telegram_member_guides(chat_id,member_id,goal,updated_ms) VALUES(?,?,?,?)').run('408','excluded-guide','match',at);
 await recordHistoricalGuideStop(f.env,'409',at);
 f.raw.prepare('INSERT INTO staged_telegram_member_guide_actions VALUES(?,?,?)').run('410','m:stop',at);
 const deliveries=[];const transport=async(url,opts)=>{const body=JSON.parse(opts.body);deliveries.push(body);if(body.chat_id===302)throw Error('ambiguous');return Response.json({ok:true,result:{chat:{id:body.chat_id,type:'private'},message_id:100}})};
 const {privateKey,publicKey}=generateKeyPairSync('ed25519'),pk=publicKey.export({type:'spki',format:'der'}).subarray(-32).toString('hex');
 const run=(action='historical-guide-invites',time=at,valid=true)=>{const ts=String(Math.floor(time/1000)),proof=valid?sign(null,Buffer.from(['emorva-engagement-v1','POST',endpoint,action,ts].join('\n')),privateKey).toString('hex'):'0'.repeat(128);return engagementPost(new Request(endpoint,{method:'POST',headers:{'x-emorva-engagement-action':action,'x-emorva-engagement-time':ts,'x-emorva-engagement-proof':proof},body:JSON.stringify({chat_id:9999,text:'FORGED'})}),f.env,{publicKey:pk,expiresAt:1799362800,now:time,transport})};
 assert.equal((await run('historical-guide-invites',at,false)).status,403);assert.equal(deliveries.length,0);
 assert.deepEqual(await (await run()).json(),{attempted:5,delivered:4});assert.deepEqual(deliveries.map(r=>r.chat_id).sort((a,b)=>a-b),[101,102,301,302,303]);
 for(const r of deliveries){assert.doesNotMatch(r.text,/\bgender\b|\bage\b|\bverify\b|FORGED|North Connect|South Connect/);assert.equal(r.protect_content,true);assert.equal(r.disable_notification,true);}
 assert.match(deliveries.find(r=>r.chat_id===101).reply_markup.inline_keyboard[0][0].url,/start=agent$/);assert.equal(deliveries.find(r=>r.chat_id===301).reply_markup.inline_keyboard[0][0].callback_data,'member-guide:choose');
 assert.deepEqual(await (await run()).json(),{attempted:0,delivered:0});assert.equal(deliveries.length,5);
 // A later-discovered eligible fixture cannot exceed the immutable lifetime cap.
 member('member-sixth',399);link('member-sixth',399);
 assert.deepEqual(await (await run()).json(),{attempted:0,delivered:0});assert.equal(deliveries.length,5);
 assert.equal((await run('historical-guide-invites',1799362800*1000)).status,404);
 assert.deepEqual({...await historicalGuideInviteStatus(f.env)},{attempted:5,delivered:4,unconfirmed:1,agentAttempts:2,memberAttempts:3});
 assert.deepEqual((await (await run('status')).json()).historicalGuide,{attempted:5,delivered:4,unconfirmed:1,agentAttempts:2,memberAttempts:3});
 assert.throws(()=>f.raw.exec('DELETE FROM staged_telegram_historical_guide_invites'),/immutable/);
 assert.throws(()=>f.raw.exec('UPDATE staged_telegram_historical_invite_budget SET claims=0'),/monotonic/);
});

test('historical offer respects global notification gate, completed agent setup and current explicit stop; no repeat after uncertain send',async t=>{
 const f=fixture(t);
 for(const migration of ['telegram-account-link.sql','telegram-member-guide.sql','telegram-agent-checkin.sql','telegram-historical-guide-invites.sql'])f.raw.exec(readFileSync(new URL('../database/staged/'+migration,import.meta.url),'utf8'));
 const good=Date.parse('2026-12-27T15:25:00Z')/1000,at=Date.parse('2026-12-29T10:00:00Z');
 f.raw.prepare('INSERT INTO members(id,telegram_user_id,status) VALUES(?,?,?)').run('member-x','301','pending');
 for(const [i,id,chat] of [[1,'agent-a','101'],[2,'agent-b','102'],[3,'member-x','301']])f.raw.prepare('INSERT INTO staged_telegram_account_links VALUES(?,?,?,?,?,?,?)').run('link-'+i,id,i.toString(16).padStart(64,'0'),good+60,chat,good,good+1);
 await f.connect(101);await recordHistoricalGuideStop(f.env,'102',at);
 let count=0;const transport=async()=>{count++;throw Error('unknown')};
 assert.deepEqual(await historicalGuideInvites(f.env,{now:at,transport}),{attempted:0,delivered:0});assert.equal(count,0);
 f.env.TELEGRAM_MEMBER_NOTIFICATIONS_ENABLED='true';
 assert.deepEqual(await historicalGuideInvites(f.env,{now:at,transport}),{attempted:1,delivered:0});assert.equal(count,1);
 assert.deepEqual(await historicalGuideInvites(f.env,{now:at+1,transport}),{attempted:0,delivered:0});assert.equal(count,1);
});

function recoveryFixture(t,{incident=historicalGuideNoTransportIncident,delivered=false,missing=false}={}){
 const f=fixture(t);f.env.TELEGRAM_MEMBER_NOTIFICATIONS_ENABLED='true';
 for(const migration of ['telegram-account-link.sql','telegram-member-guide.sql','telegram-agent-checkin.sql','telegram-historical-guide-invites.sql','telegram-historical-guide-recovery.sql','telegram-channel-engagement.sql'])f.raw.exec(readFileSync(new URL('../database/staged/'+migration,import.meta.url),'utf8'));
 const good=Date.parse('2026-12-27T15:25:00Z')/1000;
 for(const [id,chat] of [['member-a','301'],['member-b','302'],['member-c','303'],['member-extra','399']])f.raw.prepare('INSERT INTO members(id,telegram_user_id,status) VALUES(?,?,?)').run(id,chat,'pending');
 const rows=[['agent-a','101','agent'],['agent-b','102','agent'],['member-a','301','member'],['member-b','302','member'],['member-c','303','member'],['member-extra','399','member']];
 rows.forEach(([id,chat,kind],i)=>{f.raw.prepare('INSERT INTO staged_telegram_account_links VALUES(?,?,?,?,?,?,?)').run('link-'+i,id,(i+1).toString(16).padStart(64,'0'),good+60,chat,good,good+1);if(i<5&&!(missing&&i===4))f.raw.prepare('INSERT INTO staged_telegram_historical_guide_invites VALUES(?,?,?,?,?)').run(id,chat,kind,incident,delivered&&i===0?incident+1:null)});
 return f;
}
test('exact incident recovery signed once, original budget and evidence preserved, no new recipients, no uncertain replay',async t=>{
 const f=recoveryFixture(t);const incident=historicalGuideNoTransportIncident,at=incident+300000;
 await recordHistoricalGuideStop(f.env,'303',at-1);
 const sends=[];const transport=async(u,o)=>{const body=JSON.parse(o.body);sends.push(body);if(body.chat_id===302)throw Error('uncertain');return Response.json({ok:true,result:{chat:{id:body.chat_id,type:'private'},message_id:900}})};
 const {privateKey,publicKey}=generateKeyPairSync('ed25519'),pk=publicKey.export({type:'spki',format:'der'}).subarray(-32).toString('hex');
 const call=(action='historical-guide-recovery-v1',time=at,valid=true)=>{const ts=String(Math.floor(time/1000)),proof=valid?sign(null,Buffer.from(['emorva-engagement-v1','POST',endpoint,action,ts].join('\n')),privateKey).toString('hex'):'0'.repeat(128);return engagementPost(new Request(endpoint,{method:'POST',headers:{'x-emorva-engagement-action':action,'x-emorva-engagement-time':ts,'x-emorva-engagement-proof':proof},body:JSON.stringify({attempted_ms:incident+1,chat_id:399,text:'FORGED'})}),f.env,{publicKey:pk,expiresAt:1799362800,now:time,transport})};
 assert.equal((await call('historical-guide-recovery-v1',at,false)).status,403);assert.equal(sends.length,0);
 assert.deepEqual(await (await call('historical-guide-invites')).json(),{attempted:0,delivered:0});assert.equal(sends.length,0);
 assert.deepEqual(await (await call()).json(),{attempted:4,delivered:3});assert.deepEqual(sends.map(s=>s.chat_id).sort((a,b)=>a-b),[101,102,301,302]);assert.ok(sends.every(s=>!s.text.includes('FORGED')));
 assert.deepEqual(await (await call()).json(),{attempted:0,delivered:0});assert.equal(sends.length,4);
 assert.equal(f.raw.prepare('SELECT claims FROM staged_telegram_historical_invite_budget').get().claims,5);
 assert.equal(f.raw.prepare('SELECT count(*) n FROM staged_telegram_historical_guide_invites WHERE attempted_ms=?').get(incident).n,5);
 assert.deepEqual({...await historicalGuideRecoveryStatus(f.env)},{runs:1,claimed:4,delivered:3,unconfirmed:1});
 assert.deepEqual({...await historicalGuideInviteStatus(f.env)},{attempted:5,delivered:3,unconfirmed:2,agentAttempts:2,memberAttempts:3});
 assert.deepEqual((await (await call('status')).json()).historicalRecovery,{runs:1,claimed:4,delivered:3,unconfirmed:1});
 assert.throws(()=>f.raw.exec('DELETE FROM staged_telegram_historical_guide_recovery_run'),/immutable/);
 assert.throws(()=>f.raw.exec('DELETE FROM staged_telegram_historical_guide_recovery'),/immutable/);
});
test('recovery refuses different timestamps, missing/confirmed original claims and expired scope',async t=>{
 const incident=historicalGuideNoTransportIncident;let calls=0;const transport=async()=>{calls++;throw Error('should never send')};
 for(const options of [{incident:incident+1},{missing:true},{delivered:true}]){
  const f=recoveryFixture(t,options);assert.deepEqual(await recoverHistoricalGuideInvites(f.env,{now:incident+300000,transport}),{attempted:0,delivered:0});assert.equal((await historicalGuideRecoveryStatus(f.env)).runs,0);
 }
 const f=recoveryFixture(t);assert.deepEqual(await recoverHistoricalGuideInvites(f.env,{now:1799362800*1000,transport}),{attempted:0,delivered:0});assert.equal(calls,0);
});
test('D1 trigger-inclusive changes are two, actual insert RETURNING is unambiguous and cap remains one',async t=>{
 const f=fixture(t);f.raw.exec(readFileSync(new URL('../database/staged/telegram-historical-guide-invites.sql',import.meta.url),'utf8'));
 const total=()=>Number(f.raw.prepare('SELECT total_changes() n').get().n);
 const before=total();f.raw.prepare('INSERT INTO staged_telegram_historical_guide_invites VALUES(?,?,?,?,NULL)').run('fixture-receipt','700','member',now);assert.equal(total()-before,2);
 assert.equal(f.raw.prepare('SELECT claims FROM staged_telegram_historical_invite_budget').get().claims,1);
 const returned=await f.env.DB.prepare('INSERT OR IGNORE INTO staged_telegram_historical_guide_invites VALUES(?,?,?,?,NULL) RETURNING member_id,chat_id,kind').bind('second-fixture','701','member',now).first();
 assert.deepEqual(returned,{member_id:'second-fixture',chat_id:'701',kind:'member'});
 const duplicate=await f.env.DB.prepare('INSERT OR IGNORE INTO staged_telegram_historical_guide_invites VALUES(?,?,?,?,NULL) RETURNING member_id').bind('second-fixture','701','member',now).first();assert.equal(duplicate,null);assert.equal(f.raw.prepare('SELECT claims FROM staged_telegram_historical_invite_budget').get().claims,2);
});
