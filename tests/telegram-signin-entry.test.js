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
 assert.equal(sent[2].reply_markup.inline_keyboard[0][0].text,"Open Emorva Mini App");
 ok=false;
 assert.equal((await submit("/start signin")).status,503);
});
