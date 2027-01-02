import test from "node:test";
import assert from "node:assert/strict";
import {approvedCrownShareUrl,crownSupportMessage,crownWhatsAppShare} from "../shared/crown-sharing";

const origin="https://emorva.afrinethub.com.ng";
const entry={signedIn:true,mine:"approved",round:"january-2027",slug:"contestant-42"};
const url=origin+"/vote/january-2027/contestant-42";

test("only an approved, signed-in contestant gets a valid personal voting link",()=>{
 assert.equal(approvedCrownShareUrl(entry,origin,null),url);
 for(const row of [
  {...entry,signedIn:false},{...entry,signedIn:undefined},{...entry,mine:"pending"},
  {...entry,mine:"withdrawn"},{...entry,mine:undefined},{...entry,round:""},
  {...entry,slug:undefined},{...entry,slug:"../../other"},{...entry,round:"bad?foo=bar"},
 ]){
  assert.equal(approvedCrownShareUrl(row,origin,null),"");
 }
});
test("canonical path stays personal and preserves only supported FLY attribution",()=>{
 assert.equal(approvedCrownShareUrl(entry,origin,"fyl-connect"),url+"?agentInvite=fyl-connect");
 assert.equal(approvedCrownShareUrl(entry,origin,"unknown"),url);
});
test("paid WhatsApp support copy preserves the real total and is optional",()=>{
 const text=crownSupportMessage(url,"paid");
 assert.match(text,/minimum of 2 votes \(₦100\)/);
 assert.match(text,/Support is completely optional/);
 assert.ok(text.endsWith(url));
 const share=new URL(crownWhatsAppShare(text));
 assert.equal(share.origin,"https://wa.me");
 assert.equal(share.searchParams.get("text"),text);
 assert.ok(!share.searchParams.has("phone"));
});
test("closed and practice copy do not solicit payments",()=>{
 assert.doesNotMatch(crownSupportMessage(url,"closed"),/₦|pay|minimum|votes/i);
 assert.doesNotMatch(crownSupportMessage(url,"practice"),/₦|pay|minimum/i);
 assert.ok(crownSupportMessage(url,"practice").endsWith(url));
});
