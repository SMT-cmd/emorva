import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {binding} from './helpers/d1-sqlite.js';
import {fylConsentVersion,ownFylCrownConsent,setOwnFylCrownConsent} from '../functions/_lib/crown-fyl-consent.js';
import {fylAnnouncementBody} from '../functions/_lib/crown-fyl-delivery.js';
const now=1000,chatId='-123';
test('main consent cannot authorize FYL; exact member, group and version required',async t=>{
 const raw=new DatabaseSync(':memory:');t.after(()=>raw.close());for(const f of ['crown-preview.sql','staged/crown-channel-announcements.sql','staged/crown-fyl-announcement-consents.sql'])raw.exec(readFileSync('database/'+f,'utf8'));
 raw.exec("INSERT INTO crown_rounds VALUES('winter',1,2000,1); INSERT INTO crown_entries(round_id,slug,member_id,display_name,photo_key,consent_ms,approved_ms) VALUES('winter','person','member','Contestant','photo',2,3); INSERT INTO crown_channel_announcement_consents VALUES('winter','person',2,'telegram-portrait-v1')");const db=binding(raw);
 const set=(memberId,optedIn,version=fylConsentVersion)=>setOwnFylCrownConsent({db,round:'winter',memberId,chatId,version,optedIn,now});
 assert.equal((await ownFylCrownConsent(db,'winter','member',chatId,now)).optedIn,false);
 await assert.rejects(set('other',true));await assert.rejects(set('member',true,'telegram-portrait-v1'));
 assert.equal((await set('member',true)).optedIn,true);assert.equal((await ownFylCrownConsent(db,'winter','member','-456',now)).optedIn,false);
 assert.equal((await set('member',false)).optedIn,false);assert.equal(raw.prepare('SELECT count(*) n FROM crown_channel_announcement_consents').get().n,1);
 raw.exec('UPDATE crown_entries SET withdrawn_ms=7');await assert.rejects(set('member',true));
});
test('named preview and both links attributable to FYL; no portrait without exact explicit candidate',()=>{
 const event={round:'winter',slug:'person'};const generic=fylAnnouncementBody(event,null);assert.equal(generic.displayState,'generic');assert.doesNotMatch(JSON.stringify(generic),/person|portrait/);
 const named=fylAnnouncementBody(event,{identified:true,name:'Contestant',voteOpen:true});assert.equal(named.displayState,'identified');assert.equal(named.body.link_preview_options.url,'https://emorva.afrinethub.com.ng/vote/winter/person?agentInvite=fyl-connect');assert.match(named.body.text,/Vote for Contestant/);assert.match(named.body.text,/https:\/\/emorva.afrinethub.com.ng\/fyl-connect\/crown/);
 assert.equal(fylAnnouncementBody(event,{identified:true,name:'<script>',voteOpen:true}).displayState,'generic');
});
