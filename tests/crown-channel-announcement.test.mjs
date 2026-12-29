import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {binding} from './helpers/d1-sqlite.js';
import {ownCrownChannelConsent,setOwnCrownChannelConsent,channelConsentVersion} from '../functions/_lib/crown-channel-consent.js';
import {crownScheduleEnv,scheduleFlag} from '../functions/_lib/crown-onboarding-schedule.js';
import {postCrownAnnouncement,crownAnnouncementText,crownChannelEnabled} from '../functions/_lib/crown-channel-announcement.js';
const now=1000;
function setup(t){
 const sql=new DatabaseSync(':memory:'); t.after(()=>sql.close());
 sql.exec(readFileSync(new URL('../database/crown-preview.sql',import.meta.url),'utf8'));
 sql.exec(readFileSync(new URL('../database/staged/crown-channel-announcements.sql',import.meta.url),'utf8'));
 sql.exec("INSERT INTO crown_rounds VALUES('winter',1,2000,1); INSERT INTO crown_entries(round_id,slug,member_id,display_name,photo_key,consent_ms,approved_ms) VALUES('winter','person','private-member','Contestant','private-photo',2,3);");
 const memberSql=new DatabaseSync(':memory:'); t.after(()=>memberSql.close());
 memberSql.exec("CREATE TABLE staged_telegram_channel_welcome(key TEXT,chat_id TEXT,enabled INTEGER); INSERT INTO staged_telegram_channel_welcome VALUES('main','-123',1)");
 const env={CROWN_SCHEDULE_CONFIG:JSON.stringify({CROWN_SCHEDULE_SCHEMA:'ready',CROWN_SCHEDULE_ENABLED:'approved',CROWN_SCHEDULED_ROUND_ID:'winter',CROWN_SCHEDULED_RULES_SHA256:'a'.repeat(64),CROWN_SCHEDULED_OWNER_RULES:'approved',CROWN_SCHEDULED_PRIZE_FUNDED:'approved',CROWN_SCHEDULED_PAID_PROVIDER_APPROVAL:'approved',CROWN_COMMUNITY_TELEGRAM_URL:'https://t.me/emorvacrown',CROWN_CHANNEL_ANNOUNCEMENTS:'approved'}),CROWN_PAYMENT_ROUTE:'paystack-direct',DB:binding(memberSql),TELEGRAM_BOT_TOKEN:'synthetic'};
 const posts=[];
 let fail=false,wrongTarget=false;
 const transport=async(u,o)=>{
 const action=u.split('/').at(-1),body=JSON.parse(o.body);
 if(action==='sendMessage'||action==='sendPhoto'){posts.push({action,...body});if(fail)throw new Error('timeout');}
 const result=action==='getMe'?{is_bot:true,username:'EmorvaBot',id:7}:action==='getChat'?{id:wrongTarget?-456:-123,type:'channel',username:'Emorva'}:action==='getChatMember'?{status:'administrator',can_post_messages:true}:{chat:{id:-123},message_id:9,...(action==='sendPhoto'?{photo:[{file_id:'synthetic'}]}:{})};
 return Response.json({ok:true,result});
 };
 const post=overrides=>postCrownAnnouncement({db:binding(sql),env,round:'winter',slug:'person',now,eligible:async()=>true,transport,...overrides});
 return {sql,env,posts,post,fail:()=>fail=true,wrongTarget:()=>wrongTarget=true};
}
test('approved earlier entrant is anonymous; no vote CTA while closed, no duplicates',async t=>{
 const {post,posts}=setup(t);
 assert.equal(await post(),'posted');assert.equal(await post(),'posted');
 assert.equal(posts.length,1);assert.equal(posts[0].action,'sendMessage');assert.match(posts[0].text,/A new contestant has joined Emorva Crown!/);assert.doesNotMatch(posts[0].text,/Contestant|person|private-|vote:/);
 assert.deepEqual(posts[0].link_preview_options,{url:"https://emorva.afrinethub.com.ng/crown?share=gallery-v2",prefer_large_media:true});assert.equal(posts[0].parse_mode,"HTML");assert.doesNotMatch(posts[0].text.replace(/<[^>]+>/g,""),/https?:/);
});
test('separate opt-in enables name and exact link, open voting CTA only',async t=>{
 const {post,posts,sql}=setup(t);
 sql.exec("INSERT INTO crown_channel_announcement_consents VALUES('winter','person',2,'telegram-portrait-v1')");
 assert.equal(await post({voteOpen:true}),'posted');assert.match(posts[0].text,/Meet Contestant/);assert.match(posts[0].text,/<a href="https:\/\/emorva.afrinethub.com.ng\/vote\/winter\/person">Vote for Contestant<\/a>/);assert.equal(posts[0].link_preview_options.url,"https://emorva.afrinethub.com.ng/vote/winter/person");
});
test('opt-in approved portrait preview uses only the public contestant page',async t=>{
 const {post,posts,sql}=setup(t);
 const key='abcdef01-1234-5678-9012-abcdef012345.jpg';
 sql.prepare("UPDATE crown_entries SET photo_key=?").run(key);
 sql.prepare("INSERT INTO crown_photos VALUES(?,?)").run(key,new Uint8Array([255,216,255,217]));
 sql.exec("INSERT INTO crown_channel_announcement_consents VALUES('winter','person',2,'telegram-portrait-v1')");
 assert.equal(await post({voteOpen:true}),'posted');assert.equal(posts[0].action,'sendMessage');
 assert.equal(posts[0].photo,undefined);assert.equal(posts[0].link_preview_options.url,'https://emorva.afrinethub.com.ng/vote/winter/person');
 assert.match(posts[0].text,/Meet Contestant/);assert.match(posts[0].text,/<a href="https:\/\/emorva.afrinethub.com.ng\/vote\/winter\/person">Vote for Contestant<\/a>/);assert.equal(posts[0].parse_mode,"HTML");assert.doesNotMatch(posts[0].text.replace(/<[^>]+>/g,""),/https?:/);assert.match(posts[0].text,/>Enter Crown free<\/a>/);
 assert.doesNotMatch(JSON.stringify(posts[0]),/private-member|private-photo|age-review|selfie|identity-document/i);
});
test('valid approved portrait without explicit channel consent never leaves website',async t=>{
 const {post,posts,sql}=setup(t);
 const key='abcdef01-1234-5678-9012-abcdef012345.jpg';
 sql.prepare("UPDATE crown_entries SET photo_key=?").run(key);sql.prepare("INSERT INTO crown_photos VALUES(?,?)").run(key,new Uint8Array([255,216,255,217]));
 assert.equal(await post(),'posted');assert.equal(posts[0].action,'sendMessage');assert.equal(posts[0].photo,undefined);assert.doesNotMatch(posts[0].text,/Contestant|person|abcdef01/);
});
test('ambiguous opted-in preview send never replays',async t=>{
 const {post,posts,sql,fail}=setup(t);
 const key='abcdef01-1234-5678-9012-abcdef012345.jpg';
 sql.prepare("UPDATE crown_entries SET photo_key=?").run(key);sql.prepare("INSERT INTO crown_photos VALUES(?,?)").run(key,new Uint8Array([255,216,255,217]));
 sql.exec("INSERT INTO crown_channel_announcement_consents VALUES('winter','person',2,'telegram-portrait-v1')");
 fail();await assert.rejects(post());assert.equal(await post(),'unconfirmed');assert.equal(posts.length,1);assert.equal(posts[0].action,'sendMessage');
});
test('unapproved, withdrawn, ineligible, wrong channel and disabled never post',async t=>{
 const {post,posts,env,sql,wrongTarget}=setup(t);
 assert.equal(await post({eligible:async()=>false}),'ineligible');
 sql.exec("UPDATE crown_entries SET approved_ms=NULL");assert.equal(await post(),'ineligible');
 sql.exec("UPDATE crown_entries SET approved_ms=3,withdrawn_ms=4");assert.equal(await post(),'ineligible');
 sql.exec("UPDATE crown_entries SET withdrawn_ms=NULL");wrongTarget();assert.equal(await post(),'unavailable');
 env.CROWN_CHANNEL_ANNOUNCEMENTS='disabled';assert.equal(await post(),'disabled');assert.equal(posts.length,0);
});
test('ambiguous delivery never replays',async t=>{
 const {post,posts,fail}=setup(t);fail();await assert.rejects(post());assert.equal(await post(),'unconfirmed');assert.equal(posts.length,1);
});
test('untrusted names/slug cannot enter message; generic fallback',()=>{
 const text=crownAnnouncementText('winter','bad/?','<script>',true,false);assert.doesNotMatch(text,/script|bad\/\?/);
});

test('existing member owns pending opt-in and can revoke before approval',async t=>{
 const {sql,post,posts}=setup(t);const db=binding(sql);sql.exec("UPDATE crown_entries SET approved_ms=NULL");
 const set=(memberId,optedIn,version=channelConsentVersion)=>setOwnCrownChannelConsent({db,round:'winter',memberId,version,optedIn,now});
 assert.deepEqual(await ownCrownChannelConsent(db,'winter','private-member',now),{optedIn:false,version:channelConsentVersion});
 await assert.rejects(set('different-member',true));await assert.rejects(set('private-member',true,'old-version'));
 assert.equal((await set('private-member',true)).optedIn,true);
 assert.equal((await ownCrownChannelConsent(db,'winter','private-member',now)).optedIn,true);
 assert.equal(await post(),'ineligible');
 assert.equal((await set('private-member',false)).optedIn,false);
 sql.exec("UPDATE crown_entries SET approved_ms=3");
 assert.equal(await post(),'posted');assert.equal(posts[0].action,'sendMessage');
 assert.equal((await set('private-member',true)).optedIn,true);
 assert.equal(await post(),'posted');assert.equal(posts.length,1);
 assert.equal((await set('private-member',false)).optedIn,false);
 sql.exec("UPDATE crown_entries SET withdrawn_ms=4");await assert.rejects(set('private-member',true));
 assert.equal(await ownCrownChannelConsent(db,'winter','private-member',now),null);
});

test('bundled announcement flag preserves existing schedule settings and strict defaults',async t=>{
 const {env,post,posts}=setup(t);
 assert.equal(Object.hasOwn(env,'CROWN_CHANNEL_ANNOUNCEMENTS'),false);
 assert.equal(crownChannelEnabled(env),true);assert.equal(scheduleFlag(env),true);
 assert.equal(crownScheduleEnv(env,'CROWN_COMMUNITY_TELEGRAM_URL'),'https://t.me/emorvacrown');
 assert.equal(crownChannelEnabled({...env,CROWN_CHANNEL_ANNOUNCEMENTS:'disabled'}),false);
 assert.equal(crownChannelEnabled({...env,CROWN_SCHEDULE_CONFIG:JSON.stringify({CROWN_CHANNEL_ANNOUNCEMENTS:true})}),false);
 assert.equal(crownChannelEnabled({...env,CROWN_SCHEDULE_CONFIG:JSON.stringify({CROWN_CHANNEL_ANNOUNCEMENTS:'approved',unknown:'value'})}),false);
 assert.equal(crownChannelEnabled({}),false);
 assert.equal(await post(),'posted');assert.equal(posts.length,1);
});

test('HTML names and CTA labels escaped without exposing raw URLs',()=>{
 const value=crownAnnouncementText('winter','person',"O'Neil",true,true);
 assert.match(value,/O&#39;Neil/);assert.match(value,/>Vote for O&#39;Neil<\/a>/);
 assert.doesNotMatch(value.replace(/<[^>]+>/g,''),/https?:/);
});
test('revocation between approval and delivery is respected by final consent read',async t=>{
 const {post,posts,sql}=setup(t);sql.exec("INSERT INTO crown_channel_announcement_consents VALUES('winter','person',2,'telegram-portrait-v1')");
 let called=0;
 const result=await post({eligible:async()=>{called++;if(called===1)sql.exec("DELETE FROM crown_channel_announcement_consents");return true;}});
 assert.equal(result,'posted');assert.equal(posts[0].action,'sendMessage');assert.doesNotMatch(posts[0].text,/Contestant|person/);assert.deepEqual(posts[0].link_preview_options,{url:"https://emorva.afrinethub.com.ng/crown?share=gallery-v2",prefer_large_media:true});
});
