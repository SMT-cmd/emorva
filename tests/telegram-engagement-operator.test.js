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
