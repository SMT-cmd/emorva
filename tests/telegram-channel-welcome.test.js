import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {generateKeyPairSync,sign} from "node:crypto";
import {binding} from "./helpers/d1-sqlite.js";
import {handleChannelJoin,welcomeText,welcomeCooldownMs} from "../functions/_lib/telegram-channel-welcome.js";
import {welcomeSetup} from "../functions/_lib/telegram-welcome-operator.js";
const now=Date.now(),chat={type:"channel",id:-1001234567890,username:"Emorva"};
function fixture(t){
 const raw=new DatabaseSync(":memory:");t.after(()=>raw.close());
 raw.exec(readFileSync(new URL("../database/staged/telegram-channel-welcome.sql",import.meta.url),"utf8"));
 const calls=[],env={DB:binding(raw),TELEGRAM_BOT_TOKEN:"123456789:abcdefghijklmnopqrstuvwxy123456789",TELEGRAM_WEBHOOK_SECRET:"fixture-secret"};
 let allowed=["message","callback_query"];
 const transport=async(url,o)=>{
  const method=url.split("/").pop(),body=JSON.parse(o.body);calls.push({method,body});
  const result={getMe:{is_bot:true,id:123,username:"EmorvaBot"},getChat:chat,getChatMember:{status:"administrator",can_post_messages:true,can_edit_messages:true},getWebhookInfo:{url:"https://emorva.pages.dev/api/telegram/webhook",allowed_updates:allowed,max_connections:40},setWebhook:true,sendMessage:{chat,message_id:5},pinChatMessage:true}[method];
  if(method==="setWebhook")allowed=body.allowed_updates;
  return Response.json({ok:true,result});
 };
 return {raw,env,calls,transport};
}
const event=(id,at=now,c=chat,old="left",next="member",bot=false)=>({chat_member:{chat:c,date:Math.floor(at/1000),old_chat_member:{status:old,user:{id,is_bot:bot}},new_chat_member:{status:next,user:{id,is_bot:bot}}}});
test("15 distinct joins, dedup replay and rejoin, six-hour cooldown, channel isolation",async t=>{
 const f=fixture(t);f.raw.prepare("INSERT INTO staged_telegram_channel_welcome(key,chat_id,enabled,activated_ms) VALUES('main',?,1,?)").run(String(chat.id),now);
 const join=(i,at=now,c=chat,old="left",next="member",bot=false)=>handleChannelJoin(f.env,event(i,at,c,old,next,bot),{now:at,transport:f.transport});
 for(let i=1;i<=14;i++)assert.equal(await join(i),false);
 assert.equal(await join(1),false);
 assert.equal(await join(20,now,{...chat,username:"emorvacrown"}),false);
 assert.equal(await join(21,now,chat,"member","administrator"),false);
 assert.equal(await join(22,now,chat,"left","member",true),false);
 assert.equal(await join(15),true);
 assert.equal(f.calls.filter(c=>c.method==="sendMessage").length,1);
 assert.equal(f.calls[0].body.chat_id,String(chat.id));
 assert.equal(f.calls[0].body.text,welcomeText);
 for(let i=16;i<=40;i++)assert.equal(await join(i),false);
 assert.equal(await join(41,now+welcomeCooldownMs),true);
 assert.equal(f.calls.filter(c=>c.method==="sendMessage").length,2);
 assert.equal(f.raw.prepare("SELECT count(*) n FROM staged_telegram_channel_welcome_joins").get().n,41);
 assert.ok(f.raw.prepare("SELECT digest FROM staged_telegram_channel_welcome_joins LIMIT 1").get().digest.match(/^[a-f0-9]{64}$/));
});
test("signed operator verifies existing webhook, preserves updates, posts and pins exactly once",async t=>{
 const f=fixture(t),{privateKey,publicKey}=generateKeyPairSync("ed25519");
 const pub=Buffer.from(publicKey.export({format:"jwk"}).x,"base64url").toString("hex");
 const url="https://emorva.pages.dev/api/telegram/welcome-setup",ts=String(Math.floor(now/1000));
 const request=(action,valid=true)=>new Request(url,{method:"POST",headers:{"x-emorva-operator-action":action,"x-emorva-operator-time":ts,"x-emorva-operator-proof":valid?sign(null,Buffer.from(["emorva-welcome-setup-v1","POST",url,action,ts].join("\n")),privateKey).toString("hex"):"0".repeat(128)}});
 const invoke=(action,valid=true)=>welcomeSetup(request(action,valid),f.env,{now,transport:f.transport,publicKey:pub,expiresAt:Math.ceil(now/1000)+600});
 assert.equal((await invoke("activate",false)).status,403);
 assert.equal(f.calls.length,0);
 assert.equal((await invoke("status")).status,200);
 assert.equal(f.calls.filter(c=>c.method==="sendMessage").length,0);
 const r=await invoke("activate");assert.equal(r.status,200);
 assert.deepEqual(await r.json(),{channel:"@Emorva",bot:"@EmorvaBot",subscribed:true,canPost:true,canPin:true,enabled:true,initialMessageConfirmed:true,pinned:true});
 assert.deepEqual(f.calls.find(c=>c.method==="setWebhook").body.allowed_updates,["message","callback_query","chat_member"]);
 assert.equal(f.calls.find(c=>c.method==="setWebhook").body.drop_pending_updates,false);
 assert.equal((await invoke("activate")).status,200);
 assert.equal(f.calls.filter(c=>c.method==="sendMessage").length,1);
 assert.equal(f.calls.filter(c=>c.method==="pinChatMessage").length,1);
});
test("disabled or unconfigured channel performs no Telegram operation",async t=>{
 const f=fixture(t);assert.equal(await handleChannelJoin(f.env,event(100),{now,transport:f.transport}),false);assert.equal(f.calls.length,0);
});
