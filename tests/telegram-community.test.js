import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {boot} from "./helpers/website-fixture.js";
import {agentWorkspaceSql,makeAgentReferral} from "../functions/_lib/agent-workspace.js";
import {telegramCommunityInvite,telegramMembershipState,hasConfirmedCommunityJoin} from "../functions/_lib/telegram-community.js";

const time=Date.now();
function fixture(t){
 const {raw,env}=boot();t.after(()=>raw.close());
 raw.exec(readFileSync(new URL("../database/staged/telegram-community-invitations.sql",import.meta.url),"utf8"));
 raw.exec("INSERT INTO members(id,telegram_user_id,status,adult_assurance_status) VALUES('community-member','123456','active','passed'),('community-agent','123457','active','passed')");
 raw.exec("INSERT INTO members(id,status,adult_assurance_status) VALUES('community-founder','active','passed'); INSERT INTO staged_founder_roles(member_id) VALUES('community-founder')");
 raw.prepare(agentWorkspaceSql.apply).run("Fixture Agent","community-agent");
 raw.prepare(agentWorkspaceSql.approve).run(makeAgentReferral(),"community-founder","community-agent","community-founder");
 // Use a separate D1-compatible mock for the Crown entry eligibility lookup.
 env.CROWN_BUILD_WAVE_DB={prepare(){return {bind(id){return {first:async()=>id==="community-member"?{yes:1}:null}}}}};
 Object.assign(env,{EMORVA_COMMUNITY_MEMBERSHIP_SCHEMA:"ready",EMORVA_COMMUNITY_TELEGRAM_URL:"https://t.me/EmorvaCommunity",CROWN_COMMUNITY_TELEGRAM_URL:"https://t.me/EmorvaCrown",CROWN_SCHEDULED_ROUND_ID:"fixture-round",TELEGRAM_BOT_TOKEN:"fixture-token"});
 let state="left",calls=[];
 const transport=async(url,o)=>{
  assert.equal(new URL(url).origin,"https://api.telegram.org");
  assert.ok(url.endsWith("/getChatMember"));const body=JSON.parse(o.body);calls.push(body);
  return Response.json({ok:true,result:{status:state,user:{id:body.user_id}}});
 };
 const msg=id=>({chat:{type:"private",id},from:{id},message_id:931});
 return {env,raw,transport,msg,calls,setStatus:s=>state=s,ask:(id,opts={})=>telegramCommunityInvite(env,msg(id),{transport,now:time,...opts})};
}
test("community notification only once, membership confirmation suppresses subsequent prompts",async t=>{
 const f=fixture(t);
 const first=await f.ask(123456);
 assert.equal(first.keyboard.inline_keyboard.length,3);
 assert.equal(f.calls.length,2);
 assert.equal(await f.ask(123456),null);
 assert.equal(f.calls.length,2);
 f.setStatus("member");
 const confirmed=await f.ask(123456,{manual:true,now:time+16000});
 assert.match(confirmed.text,/all set/);
 assert.equal(f.calls.length,4);
 assert.equal(await f.ask(123456,{now:time+20000}),null);
 assert.equal(f.raw.prepare("SELECT count(*) n FROM staged_telegram_community_invitations WHERE state='joined'").get().n,2);
 assert.equal(await f.ask(123457),null);
 assert.equal(f.calls.length,4);
});
test("unknown provider state is not considered nonmembership; blocked until retry",async t=>{
 const f=fixture(t);
 f.setStatus("unknown");
 assert.equal(await f.ask(123456),null);
 assert.equal(await f.ask(123456),null);
 assert.equal(f.calls.length,2);
 assert.equal(telegramMembershipState({status:"restricted",is_member:true}),"joined");
 assert.equal(telegramMembershipState({status:"restricted",is_member:false}),"offered");
 assert.equal(telegramMembershipState({status:"administrator"}),"joined");
 assert.equal(telegramMembershipState({status:"left"}),"offered");
 assert.equal(telegramMembershipState(null),"unknown");
});

test("website observes durable own-channel confirmation without querying Telegram",async t=>{
 const f=fixture(t),url="https://t.me/EmorvaCrown";
 assert.equal(await hasConfirmedCommunityJoin(f.env,"community-member",url),false);
 await f.ask(123456);
 assert.equal(await hasConfirmedCommunityJoin(f.env,"community-member",url),false);
 f.setStatus("member");
 await f.ask(123456,{manual:true,now:time+16000});
 const calls=f.calls.length;
 assert.equal(await hasConfirmedCommunityJoin(f.env,"community-member",url),true);
 assert.equal(await hasConfirmedCommunityJoin(f.env,"community-agent",url),false);
 assert.equal(await hasConfirmedCommunityJoin(f.env,"community-member","https://t.me/DifferentChannel"),false);
 assert.equal(await hasConfirmedCommunityJoin(f.env,"community-member","https://t.me/+privateInvite123"),false);
 assert.equal(await hasConfirmedCommunityJoin({...f.env,EMORVA_COMMUNITY_MEMBERSHIP_SCHEMA:"off"},"community-member",url),false);
 assert.equal(await hasConfirmedCommunityJoin({...f.env,DB:{prepare(){throw Error("offline")}}},"community-member",url),false);
 assert.equal(f.calls.length,calls);
});
