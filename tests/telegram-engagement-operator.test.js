import assert from 'node:assert/strict';
import test from 'node:test';
import {generateKeyPairSync,sign} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {binding} from './helpers/d1-sqlite.js';
import {engagementPost,endpoint,dailySlot} from '../functions/_lib/telegram-engagement-operator.js';
const time=Date.parse('2026-12-28T08:30:00+01:00'),evening=Date.parse('2026-12-28T20:30:00+01:00');
test('signed channel send is fixed, idempotent, timed, and anonymous',async t=>{
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 for(const path of ['telegram-channel-welcome.sql','telegram-channel-engagement.sql'])db.exec(readFileSync(new URL('../database/staged/'+path,import.meta.url),'utf8'));
 db.exec("INSERT INTO staged_telegram_channel_welcome(key,chat_id,enabled) VALUES('main','-123',1)");
 const {privateKey,publicKey}=generateKeyPairSync('ed25519'),pk=publicKey.export({type:'spki',format:'der'}).subarray(-32).toString('hex');
 const sends=[],edits=[];let mismatch=false,fail=false;
 const transport=async(url,opts)=>{const method=url.split('/').at(-1),body=JSON.parse(opts.body);let result;
 switch(method){case 'getMe':result={id:42,is_bot:true,username:'EmorvaBot'};break;case 'getChat':result={id:-123,type:'channel',username:mismatch?'wrong':'Emorva'};break;case 'getChatMember':result={status:'administrator',can_post_messages:true,can_edit_messages:true};break;case 'editMessageText':edits.push(body);result={chat:{id:-123},message_id:body.message_id};break;case 'sendMessage':case 'sendPoll':sends.push({method,body});if(fail)throw Error('timeout');result={chat:{id:-123},message_id:sends.length,...(method==='sendPoll'?{poll:{is_anonymous:true}}:{})};break;default:throw Error('unexpected method');}
 return Response.json({ok:true,result});};
 const env={DB:binding(db),TELEGRAM_BOT_TOKEN:'fixture'};
 const call=(action,now=time,signature=true)=>{const ts=String(Math.floor(now/1000)),proof=signature?sign(null,Buffer.from(['emorva-engagement-v1','POST',endpoint,action,ts].join('\n')),privateKey).toString('hex'):'0'.repeat(128);return engagementPost(new Request(endpoint,{method:'POST',headers:{'x-emorva-engagement-action':action,'x-emorva-engagement-time':ts,'x-emorva-engagement-proof':proof}}),env,{publicKey:pk,expiresAt:Date.parse('2027-01-07T23:00:00Z')/1000,now,transport});};
 assert.equal((await call('recovery',time,false)).status,403);assert.equal((await call('guide')).status,409);assert.equal((await call('edit-recovery')).status,409);
 mismatch=true;assert.equal((await call('recovery')).status,409);mismatch=false;
 assert.equal((await call('recovery')).status,200);assert.equal((await call('recovery')).status,200);assert.equal(sends.length,1);
 assert.equal((await call('edit-recovery')).status,200);assert.equal(edits.length,1);assert.equal(edits[0].message_id,1);assert.equal(edits[0].parse_mode,'HTML');assert.match(edits[0].text,/<a href="https:\/\/emorva.afrinethub.com.ng\/app">Continue where you stopped<\/a>/);assert.equal(sends.length,1);
 assert.equal((await call('guide',time+1799999)).status,409);assert.equal((await call('guide',time+1800000)).status,200);
 assert.equal((await call('daily',evening-1)).status,409);assert.equal((await call('daily',evening)).status,200);assert.equal((await call('daily',evening)).status,200);
 assert.equal(sends.length,3);assert.equal(sends[2].method,'sendPoll');assert.equal(sends[2].body.is_anonymous,true);assert.equal(sends[2].body.chat_id,-123);
 fail=true;assert.equal((await call('daily',evening+86400000)).status,502);assert.equal((await call('daily',evening+86400000)).status,409);assert.equal(sends.length,4);
 assert.equal((await call('daily',Date.parse('2027-01-08T20:30:00+01:00'))).status,404);
 const s=await (await call('status')).json();assert.equal(s.posts.length,4);assert.equal(s.posts.filter(x=>x.message_id).length,3);
});
test('daily window is WAT, never backfills dates, and does not collect exact addresses',()=>{
 assert.equal(dailySlot(evening).key,'daily-2026-12-28');assert.equal(dailySlot(evening+45*60000),null);
 const region=dailySlot(evening+2*86400000).content;assert.equal(region.method,'sendPoll');assert.equal(region.body.is_anonymous,true);assert.ok(region.body.options.some(x=>x.text==='Prefer not to say'));
 assert.equal(dailySlot(Date.parse('2027-01-08T20:30:00+01:00')),null);
});
for(const editFails of [false,true])test('onboarding notice and initial pinned welcome edit are independently claimed, scoped and never replayed: '+(editFails?'ambiguous edit':'confirmed edit'),async t=>{
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 for(const path of ['telegram-channel-welcome.sql','telegram-channel-engagement.sql','telegram-onboarding-update.sql'])db.exec(readFileSync(new URL('../database/staged/'+path,import.meta.url),'utf8'));
 db.exec("INSERT INTO staged_telegram_channel_welcome(key,chat_id,enabled,pinned,initial_message_id) VALUES('main','-123',1,1,3)");
 const {privateKey,publicKey}=generateKeyPairSync('ed25519'),pk=publicKey.export({type:'spki',format:'der'}).subarray(-32).toString('hex');
 const sends=[],edits=[];let pin=4,mismatch=true,fail=false;
 const transport=async(url,opts)=>{const method=url.split('/').at(-1),body=JSON.parse(opts.body);let result;
 switch(method){case 'getMe':result={id:42,is_bot:true,username:'EmorvaBot'};break;case 'getChat':result={id:-123,type:'channel',username:mismatch?'wrong':'Emorva',pinned_message:{message_id:pin}};break;case 'getChatMember':result={status:'administrator',can_post_messages:true,can_edit_messages:true};break;case 'editMessageText':edits.push(body);if(fail)throw Error('timeout');result={chat:{id:-123},message_id:body.message_id};break;case 'sendMessage':sends.push(body);result={chat:{id:-123},message_id:20};break;default:throw Error('unexpected method');}
 return Response.json({ok:true,result});};
 const env={DB:binding(db),TELEGRAM_BOT_TOKEN:'fixture'};
 const call=(action,valid=true)=>{const ts=String(Math.floor(time/1000)),proof=valid?sign(null,Buffer.from(['emorva-engagement-v1','POST',endpoint,action,ts].join('\n')),privateKey).toString('hex'):'0'.repeat(128);return engagementPost(new Request(endpoint,{method:'POST',headers:{'x-emorva-engagement-action':action,'x-emorva-engagement-time':ts,'x-emorva-engagement-proof':proof}}),env,{publicKey:pk,expiresAt:Date.parse('2027-01-07T23:00:00Z')/1000,now:time,transport});};
 const update='onboarding-update-v1',edit='edit-pinned-welcome-v1';
 assert.equal((await call(update,false)).status,403);assert.equal((await call(update)).status,409);mismatch=false;
 assert.equal((await call(update)).status,409);assert.equal(sends.length,0);
 db.exec("INSERT INTO staged_telegram_engagement_posts(key,attempted_ms,confirmed_ms,message_id) VALUES('daily-2026-12-28',1,1,12)");
 assert.equal((await call(edit)).status,409);pin=3;
 assert.equal((await call(update)).status,200);assert.equal((await call(update)).status,200);assert.equal(sends.length,1);
 assert.match(sends[0].text,/verification privately/);assert.match(sends[0].text,/Join matchmaking/);assert.match(sends[0].text,/Enter Emorva Crown free/);assert.match(sends[0].text,/18\+ declaration, no signup needed/);assert.equal(sends[0].parse_mode,'HTML');assert.equal(sends[0].disable_notification,true);assert.deepEqual(sends[0].reply_parameters,{message_id:12,allow_sending_without_reply:false});assert.match(sends[0].text,/trouble signing up yesterday/);assert.match(sends[0].text,/give Emorva another try/);
 fail=editFails;assert.equal((await call(edit)).status,editFails?502:200);assert.equal((await call(edit)).status,editFails?409:200);assert.equal(edits.length,1);assert.equal(edits[0].message_id,3);
 const status=await (await call('status')).json();assert.equal(status.posts.length,1);assert.equal(status.posts[0].message_id,12);assert.equal(status.onboarding.length,2);assert.equal(status.onboarding.find(x=>x.key===update).message_id,20);assert.equal(status.onboarding.find(x=>x.key===edit).confirmed_ms,editFails?null:time);
 assert.equal(db.prepare("SELECT initial_message_id,pinned FROM staged_telegram_channel_welcome WHERE key='main'").get().initial_message_id,3);
});
for(const editFails of [false,true])test('concise edit targets only exact confirmed onboarding message and never sends or replays: '+editFails,async t=>{
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 for(const path of ['telegram-channel-welcome.sql','telegram-channel-engagement.sql','telegram-onboarding-update.sql','telegram-onboarding-concise-edit.sql'])db.exec(readFileSync(new URL('../database/staged/'+path,import.meta.url),'utf8'));
 db.exec("INSERT INTO staged_telegram_channel_welcome(key,chat_id,enabled,pinned,initial_message_id) VALUES('main','-123',1,1,3); INSERT INTO staged_telegram_engagement_posts(key,attempted_ms,confirmed_ms,message_id) VALUES('daily-2026-12-28',1,1,12)");
 const {privateKey,publicKey}=generateKeyPairSync('ed25519'),pk=publicKey.export({type:'spki',format:'der'}).subarray(-32).toString('hex');
 let edits=[],mismatch=false,allowed=true;const transport=async(url,opts)=>{const method=url.split('/').at(-1),body=JSON.parse(opts.body);let result;
 switch(method){case 'getMe':result={id:42,is_bot:true,username:'EmorvaBot'};break;case 'getChat':result={id:-123,type:'channel',username:mismatch?'wrong':'Emorva'};break;case 'getChatMember':result={status:'administrator',can_edit_messages:allowed};break;case 'editMessageText':edits.push(body);if(editFails)throw Error('timeout');result={chat:{id:-123},message_id:body.message_id};break;default:assert.fail('Unexpected method: '+method);}
 return Response.json({ok:true,result});};
 const env={DB:binding(db),TELEGRAM_BOT_TOKEN:'fixture'},action='edit-onboarding-concise-v1';
 const call=(valid=true)=>{const ts=String(Math.floor(time/1000)),proof=valid?sign(null,Buffer.from(['emorva-engagement-v1','POST',endpoint,action,ts].join('\n')),privateKey).toString('hex'):'0'.repeat(128);return engagementPost(new Request(endpoint,{method:'POST',headers:{'x-emorva-engagement-action':action,'x-emorva-engagement-time':ts,'x-emorva-engagement-proof':proof}}),env,{publicKey:pk,expiresAt:Date.parse('2027-01-07T23:00:00Z')/1000,now:time,transport});};
 assert.equal((await call(false)).status,403);assert.equal((await call()).status,409);
 db.exec("INSERT INTO staged_telegram_onboarding_update(key,attempted_ms,confirmed_ms,message_id) VALUES('onboarding-update-v1',1,1,17)");assert.equal((await call()).status,409);
 db.exec("UPDATE staged_telegram_onboarding_update SET message_id=16 WHERE key='onboarding-update-v1'");mismatch=true;assert.equal((await call()).status,409);mismatch=false;allowed=false;assert.equal((await call()).status,409);allowed=true;
 assert.equal((await call()).status,editFails?502:200);assert.equal((await call()).status,editFails?409:200);assert.equal(edits.length,1);assert.equal(edits[0].message_id,16);assert.equal(edits[0].chat_id,-123);assert.match(edits[0].text,/Join matchmaking/);assert.match(edits[0].text,/Enter Emorva Crown free/);assert.equal(edits[0].parse_mode,'HTML');
 assert.equal(db.prepare("SELECT confirmed_ms FROM staged_telegram_onboarding_concise_edit").get().confirmed_ms,editFails?null:time);assert.equal(db.prepare("SELECT confirmed_ms FROM staged_telegram_onboarding_update WHERE key='onboarding-update-v1'").get().confirmed_ms,1);
});
