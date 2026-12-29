import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {onRequestPost as webhook} from "../functions/api/telegram/webhook.js";

test("website sign-in starts Telegram with a dedicated payload and bot returns a canonical Mini App button",async t=>{
 const code=readFileSync(new URL("../src/TelegramWebSignin.tsx",import.meta.url),"utf8");
 assert.match(code,/https:\/\/t\.me\/EmorvaBot\?start=signin/);
 const env={TELEGRAM_BOT_TOKEN:"fixture-only",TELEGRAM_WEBHOOK_SECRET:"test-only"};
 const sent=[];
 let ok=true;
 t.mock.method(globalThis,"fetch",async(url,options)=>{
  assert.equal(new URL(url).host,"api.telegram.org");
  sent.push(JSON.parse(options.body));
  return Response.json({ok},{status:ok?200:503});
 });
 const submit=(text,{secret="test-only",...fields}={})=>webhook({env,request:new Request("https://emorva.example/api/telegram/webhook",{
  method:"POST",headers:{"content-type":"application/json","x-telegram-bot-api-secret-token":secret},
  body:JSON.stringify({message:{text,chat:{type:"private",id:20},from:{id:20},...fields}}),
 })});
 assert.equal((await submit("/start signin",{secret:"wrong"})).status,403);
 assert.equal((await submit("/start signin",{chat:{type:"group",id:20}})).status,200);
 assert.equal(sent.length,0);
 assert.equal((await submit("/start signin")).status,200);
 assert.equal(sent[0].chat_id,20);
 assert.match(sent[0].text,/one-time code/);
 const link=sent[0].reply_markup.inline_keyboard[0][0].web_app.url;
 assert.equal(link,"https://emorva.afrinethub.com.ng/app?entry=telegram-signin&view=profile");
 const referral="356f78b09e89110655736ab7d660aeb42f88";
 assert.equal((await submit("/start ref_"+referral)).status,200);
 assert.equal(new URL(sent[1].reply_markup.inline_keyboard[0][0].web_app.url).searchParams.get("join"),referral);
 assert.equal((await submit("/start")).status,200);
 const rows=sent[2].reply_markup.inline_keyboard;
 assert.match(rows[0][0].url,/crown#join-crown$/);
 assert.match(rows[0][1].url,/crown#leaderboard$/);
 assert.match(rows[1][0].url,/mode=signup/);
 for(const [input,pattern] of [["/start crown",/join-crown/],["/vote",/leaderboard/],["matchmaking",/mode=signup/],["/whatsapp",/emorva\.afrinethub\.com\.ng\/api\/whatsapp$/],["/help",/join-crown/],["/menu@EmorvaBot",/join-crown/]]){
  assert.equal((await submit(input)).status,200);
  assert.match(sent.at(-1).reply_markup.inline_keyboard[0][0].url,pattern);
 }
 assert.equal((await submit("/menu",{from:{id:21}})).status,200);
 assert.equal(sent.length,9);
 ok=false;
 assert.equal((await submit("/start signin")).status,503);
});

test("guide keeps Telegram buttons usable and accepts menu callbacks",async t=>{
 const {guide,channelGuide}=await import("../functions/_lib/telegram-guide.js");
 for(const term of ["hi","/crown","/whatsapp","/vote","/match","/menu","/start match"]){
  const m=guide(term);
  assert.ok(m.text.length<1000);
  for(const b of m.reply_markup.inline_keyboard.flat()){
   if(b.url)assert.ok(["emorva.afrinethub.com.ng","t.me","chat.whatsapp.com","wa.me","whatsapp.com"].includes(new URL(b.url).hostname));
   else assert.ok(["guide","back"].includes(b.callback_data));
  }
 }
 assert.match(channelGuide,/join-crown/);
 assert.match(channelGuide,/leaderboard/);
 const calls=[];
 t.mock.method(globalThis,"fetch",async(url,opts)=>{calls.push(JSON.parse(opts.body));return Response.json({ok:true})});
 const env={TELEGRAM_BOT_TOKEN:"fixture",TELEGRAM_WEBHOOK_SECRET:"fixture"};
 const callback_query={id:"123",data:"guide",from:{id:2},message:{chat:{id:2,type:"private"}}};
 const response=await webhook({env,request:new Request("https://example.org",{method:"POST",headers:{"X-Telegram-Bot-Api-Secret-Token":"fixture"},body:JSON.stringify({callback_query})})});
 assert.equal(response.status,200);
 assert.equal(calls[1].text,guide().text);
});

test('welcome, bot menu and Crown guide describe private manual review without requiring Telegram',async()=>{
 const {guide,channelGuide,onboardingUpdate}=await import('../functions/_lib/telegram-guide.js');
 for(const copy of [guide().text,channelGuide]){
  assert.match(copy,/confirm your email/i);assert.match(copy,/selfie and an ID/);assert.match(copy,/founder (checks|reviews)/);assert.match(copy,/Telegram linking is optional for Crown/);assert.match(copy,/before payment/);assert.doesNotMatch(copy,/instant/i);
 }
 assert.match(onboardingUpdate,/trouble signing up yesterday/);assert.match(onboardingUpdate,/verification privately/);assert.match(onboardingUpdate,/Join matchmaking/);assert.match(onboardingUpdate,/Enter Emorva Crown free/);assert.ok(onboardingUpdate.replace(/<[^>]*>/g,'').split(/\s+/).length<85);
 assert.match(guide('/crown').text,/No matchmaking profile or Telegram link needed/);
 assert.match(guide('/vote').text,/complete your private age verification before payment/);
});
