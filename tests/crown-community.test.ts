import {test} from "node:test";
import assert from "node:assert/strict";
import {crownCommunityUrl,crownCommunityEligible} from "../shared/crown-community";
test("only clean official Telegram group invites are permitted",()=>{
 for(const s of ["https://t.me/EmorvaCrown","https://t.me/+fixtureInvite123","https://t.me/joinchat/fixtureInvite123"])assert.equal(crownCommunityUrl(s),s);
 for(const s of ["https://t.me.evil.test/EmorvaCrown","http://t.me/EmorvaCrown","javascript:alert(1)","https://t.me/share","https://t.me/EmorvaCrown?text=secret","https://other.test/+fixtureInvite123","https://t.me@evil.test/a","https://t.me/EmorvaCrown#x"])assert.equal(crownCommunityUrl(s),null);
});
test("community invitation is only for a signed-in active contestant with nonwithdrawn entry",()=>{
 const good={round:"round-one",signedIn:true,phase:"open",mine:"pending",community:"https://t.me/EmorvaCrown"};
 assert.equal(crownCommunityEligible(good),true);
 assert.equal(crownCommunityEligible({...good,mine:"approved"}),true);
 for(const v of [{signedIn:false},{phase:"closed"},{mine:"withdrawn"},{mine:undefined},{round:undefined},{practice:true},{sandbox:true},{community:"https://evil.test"}])assert.equal(crownCommunityEligible({...good,...v}),false);
});
