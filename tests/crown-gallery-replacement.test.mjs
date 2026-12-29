import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {binding} from './helpers/d1-sqlite.js';
import {createCrownSchedule,selectCrownVotingStart,minimumOnboardingMs} from '../functions/_lib/crown-onboarding-schedule.js';
import {engagementPost,endpoint} from '../functions/_lib/telegram-engagement-operator.js';
import {replacementAction,replacementEditAction,replacementRound,crownGalleryReplacementSlot} from '../functions/_lib/crown-gallery-replacement.js';
const opens=Date.parse('2026-12-25T00:00:00+01:00'),start=opens+minimumOnboardingMs,closes=Date.parse('2027-01-08T00:00:00+01:00');
const round={id:replacementRound,opens_ms:opens,closes_ms:closes};
const rules=[
 "Contestant onboarding opens: "+new Date(opens).toISOString()+".",
 "Entries and voting close: "+new Date(closes).toISOString()+" (exclusive).",
 "Voting start will be announced separately after at least 72 hours of free onboarding. Registration remains open through closing.",
 "Voting price: NGN 50.00 per vote; 2 to 1,000 whole votes per checkout.",
 "Contest qualification: 1500 confirmed on-time votes.",
 "Organizer-funded fixed prize: NGN 100000.00."
].join("\n");
const digest=createHash('sha256').update(rules).digest('hex');
async function setup(t){
 const raw=new DatabaseSync(':memory:'),member=new DatabaseSync(':memory:');t.after(()=>{raw.close();member.close()});
 for(const f of ['crown-build-wave-live.sql','crown-direct-paystack.sql','crown-onboarding-schedule.sql','crown-channel-announcements.sql'])raw.exec(readFileSync(new URL('../database/staged/'+f,import.meta.url),'utf8'));
 for(const f of ['telegram-channel-welcome.sql','telegram-channel-engagement.sql','telegram-crown-gallery-replacement.sql','telegram-crown-gallery-preview-edit.sql'])member.exec(readFileSync(new URL('../database/staged/'+f,import.meta.url),'utf8'));
 member.exec("INSERT INTO staged_telegram_channel_welcome(key,chat_id,enabled) VALUES('main','-123',1)");
 const env={CROWN_BUILD_WAVE_DB:binding(raw),DB:binding(member),TELEGRAM_BOT_TOKEN:'fixture',CROWN_PAYMENT_ROUTE:'paystack-direct',CROWN_SCHEDULE_SCHEMA:'ready',CROWN_SCHEDULE_ENABLED:'approved',CROWN_SCHEDULED_ROUND_ID:round.id,CROWN_SCHEDULED_RULES_SHA256:digest,CROWN_SCHEDULED_OWNER_RULES:'approved',CROWN_SCHEDULED_PRIZE_FUNDED:'approved',CROWN_SCHEDULED_PAID_PROVIDER_APPROVAL:'approved',CROWN_CHANNEL_ANNOUNCEMENTS:'approved',EMORVA_PAYSTACK_MERCHANT_ID:'2159180',EMORVA_PAYSTACK_SECRET_KEY:'sk_live_fixture-only-never-real-payment',EMORVA_PAYSTACK_ENABLED:'approved',CROWN_DIRECT_PAYSTACK_SCHEMA:'ready',CROWN_DIRECT_PAYSTACK_PUBLIC:'approved',CROWN_DIRECT_PAYSTACK_OWNER_RULES:'approved',CROWN_DIRECT_PAYSTACK_PRIZE_FUNDED:'approved',CROWN_DIRECT_PAYSTACK_COLLECTION:'approved',CROWN_DIRECT_PAYSTACK_PROVIDER_APPROVAL:'approved',CROWN_DIRECT_PAYSTACK_RISK_OPERATIONS:'approved',CROWN_DIRECT_PAYSTACK_EMAIL_SECRET:'fixture-email-secret-never-real-12345'};
 await createCrownSchedule({db:env.CROWN_BUILD_WAVE_DB,env,actor:'founder',body:{id:round.id,opensMs:opens,closesMs:closes,rules,confirmSchedule:true},now:opens-1000});
 await selectCrownVotingStart({db:env.CROWN_BUILD_WAVE_DB,env,actor:'founder',round,body:{confirmVotingStart:true,votingOpensMs:start},now:opens});
 raw.prepare("INSERT INTO crown_entries VALUES(?,?,?,?,?,?,?,NULL)").run(round.id,'private-slug','private-member','Private Name','private.jpg',opens,opens);
 raw.prepare("INSERT INTO crown_direct_entry_consents VALUES(?,?,?,?)").run(round.id,'private-slug',digest,opens);
 const seed=()=>raw.prepare("INSERT INTO crown_channel_announcements VALUES(?,?,?,?,?)").run(round.id,'private-slug',opens,opens+1,77);
 const {privateKey,publicKey}=generateKeyPairSync('ed25519'),pk=publicKey.export({type:'spki',format:'der'}).subarray(-32).toString('hex');
 let fail=false,wrong=false;const sends=[],edits=[];
 const transport=async(u,o)=>{const method=u.split('/').at(-1),body=JSON.parse(o.body);if(method==='sendMessage'){sends.push(body);if(fail)throw Error('timeout')}if(method==='editMessageText'){edits.push(body);if(fail)throw Error('timeout')}
 return Response.json({ok:true,result:method==='getMe'?{id:42,is_bot:true,username:'EmorvaBot'}:method==='getChat'?{id:wrong?-456:-123,type:'channel',username:'Emorva'}:method==='getChatMember'?{status:'administrator',can_post_messages:true,can_edit_messages:true}:{chat:{id:-123},message_id:method==='editMessageText'?body.message_id:99}});};
 const call=(now=start,signature=true,action=replacementAction)=>{const ts=String(Math.floor(now/1000)),proof=signature?sign(null,Buffer.from(['emorva-engagement-v1','POST',endpoint,action,ts].join('\n')),privateKey).toString('hex'):'0'.repeat(128);return engagementPost(new Request(endpoint,{method:'POST',headers:{'x-emorva-engagement-action':action,'x-emorva-engagement-time':ts,'x-emorva-engagement-proof':proof}}),env,{publicKey:pk,expiresAt:closes/1000,now,transport});};
 return {raw,member,seed,env,call,sends,edits,fail:()=>fail=true,wrong:()=>wrong=true,correct:()=>wrong=false};
}
test('fixed signed generic replacement requires confirmed approved prior receipt, exact channel and never duplicates',async t=>{
 const f=await setup(t);assert.equal((await f.call(start,false)).status,403);assert.equal((await f.call()).status,409);
 f.seed();f.wrong();assert.equal((await f.call()).status,409);f.correct();
 const before=f.raw.prepare("SELECT * FROM crown_channel_announcements").get();assert.equal((await f.call()).status,200);assert.equal((await f.call()).status,200);assert.equal(f.sends.length,1);
 const sent=f.sends[0];assert.equal(sent.parse_mode,'HTML');assert.equal(sent.chat_id,-123);assert.equal(sent.link_preview_options.url,'https://emorva.afrinethub.com.ng/crown?share=gallery-v2');
 assert.match(sent.text,/>Vote for your favourite<\/a>/);assert.match(sent.text,/>Enter Crown free<\/a>/);assert.doesNotMatch(sent.text,/Private Name|private-slug|private-member|private.jpg/);assert.doesNotMatch(sent.text.replace(/<[^>]+>/g,''),/https?:/);
 assert.deepEqual(f.raw.prepare("SELECT * FROM crown_channel_announcements").get(),before);
 assert.equal((await f.call(closes)).status,404);
});
test('replacement cannot replay ambiguous delivery; closed voting copy has no vote CTA',async t=>{
 const f=await setup(t);f.seed();
 const early=await crownGalleryReplacementSlot(f.env,start-1);assert.match(early.content.body.text,/>View contestants<\/a>/);assert.doesNotMatch(early.content.body.text,/>Vote for/);
 f.fail();assert.equal((await f.call()).status,502);assert.equal((await f.call()).status,409);assert.equal(f.sends.length,1);
 assert.equal(f.member.prepare("SELECT count(*) n FROM staged_telegram_crown_gallery_replacement WHERE message_id IS NULL").get().n,1);
});

test('one shot signed edit targets only the confirmed replacement message and never resends',async t=>{
 const f=await setup(t);f.seed();const edit=(signature=true)=>f.call(start,signature,replacementEditAction);
 assert.equal((await edit(false)).status,403);assert.equal((await edit()).status,409);
 assert.equal((await f.call()).status,200);
 const original=f.raw.prepare("SELECT * FROM crown_channel_announcements").get();
 const replacement=f.member.prepare("SELECT * FROM staged_telegram_crown_gallery_replacement").get();
 f.wrong();assert.equal((await edit()).status,409);f.correct();
 assert.equal((await edit()).status,200);assert.equal((await edit()).status,200);
 assert.equal(f.sends.length,1);assert.equal(f.edits.length,1);
 const body=f.edits[0];assert.equal(body.message_id,99);assert.equal(body.chat_id,-123);assert.equal(body.link_preview_options.url,'https://emorva.afrinethub.com.ng/crown?share=gallery-v2');
 assert.match(body.text,/A new contestant has joined Emorva Crown!/);assert.doesNotMatch(body.text,/Private Name|private-slug|private-member|private.jpg/);
 assert.deepEqual(f.raw.prepare("SELECT * FROM crown_channel_announcements").get(),original);
 assert.deepEqual(f.member.prepare("SELECT * FROM staged_telegram_crown_gallery_replacement").get(),replacement);
});
test('ambiguous preview edit remains one attempt, never replays or posts again',async t=>{
 const f=await setup(t);f.seed();assert.equal((await f.call()).status,200);f.fail();
 const edit=()=>f.call(start,true,replacementEditAction);
 assert.equal((await edit()).status,502);assert.equal((await edit()).status,409);
 assert.equal(f.edits.length,1);assert.equal(f.sends.length,1);
 const claim=f.member.prepare("SELECT confirmed_ms,message_id FROM staged_telegram_crown_gallery_preview_edit").get();assert.equal(claim.confirmed_ms,null);assert.equal(claim.message_id,99);
});
