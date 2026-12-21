import test from "node:test";
import assert from "node:assert/strict";
import { createHmac, generateKeyPairSync, sign } from "node:crypto";
import { authenticate } from "../functions/_lib/auth.js";
import { telegramSetup } from "../functions/_lib/telegram-setup.js";
const token="123456:"+"m".repeat(35), secret="s".repeat(64), bot="EmorvaTestBot";
const root="https://emorva.pages.dev", url=root+"/api/telegram/setup";
test("Mini App accepts valid Telegram data containing a signature field, rejects changes and duplicates",async()=>{
 const data={auth_date:String(Math.floor(Date.now()/1000)),signature:"synthetic-public-signature-field",user:JSON.stringify({id:10,first_name:"Fixture"})};
 const key=createHmac("sha256","WebAppData").update(token).digest();
 const hash=createHmac("sha256",key).update(Object.entries(data).map(([k,v])=>k+"="+v).sort().join("\n")).digest("hex");
 const q=new URLSearchParams({...data,hash});
 const request=()=>new Request(root+"/api/me",{headers:{authorization:"tma "+q}});
 assert.equal((await authenticate(request(),{TELEGRAM_BOT_TOKEN:token})).telegramId,"10");
 q.set("signature","changed");await assert.rejects(authenticate(request(),{TELEGRAM_BOT_TOKEN:token}),/Invalid Telegram signature/);
 q.set("signature",data.signature);q.append("user",data.user);await assert.rejects(authenticate(request(),{TELEGRAM_BOT_TOKEN:token}),/Invalid Telegram data/);
});
test("Only the expiring operator proof can configure the matching bot; menu and webhook are verified",async()=>{
 const {privateKey,publicKey}=generateKeyPairSync("ed25519");
 const t=1786000000;
 const data=["emorva-telegram-setup-v1","POST",url,bot.toLowerCase(),t].join("\n");
 const proof=sign(null,Buffer.from(data),privateKey).toString("hex");
 const req=()=>new Request(url,{method:"POST",headers:{"x-emorva-operator-time":String(t),"x-emorva-operator-proof":proof}});
 const env={TELEGRAM_SETUP_PUBLIC_KEY:Buffer.from(publicKey.export({format:"jwk"}).x!,"base64url").toString("hex"),TELEGRAM_SETUP_EXPIRES_AT:String(t+500),TELEGRAM_SETUP_BOT_USERNAME:bot,TELEGRAM_BOT_TOKEN:token,TELEGRAM_WEBHOOK_SECRET:secret};
 const calls:string[]=[];let hook="", menu:unknown=null;
 const transport=async (u: string, init: RequestInit)=>{
  const method=u.split("/").at(-1)!;calls.push(method);
  const v=JSON.parse(String(init.body));
  let result:unknown;
  if(method==="getMe")result={is_bot:true,username:bot};
  if(method==="getWebhookInfo")result={url:hook,pending_update_count:0};
  if(method==="getChatMenuButton")result=menu;
  if(method==="setWebhook"){assert.equal(v.secret_token,secret);assert.equal(v.drop_pending_updates,false);hook=v.url;result=true;}
  if(method==="setChatMenuButton"){menu=v.menu_button;result=true;}
  return Response.json({ok:true,result});
 };
 const deps={now:()=>t,transport};
 const discoveryProof=sign(null,Buffer.from(["emorva-telegram-setup-v1","POST",url,":discover",t].join("\n")),privateKey).toString("hex");
 const discovery=new Request(url,{method:"POST",headers:{"x-emorva-operator-bot":":discover","x-emorva-operator-time":String(t),"x-emorva-operator-proof":discoveryProof}});
 const identity=await telegramSetup(discovery,{...env,TELEGRAM_SETUP_BOT_USERNAME:":discover"},deps);
 assert.equal(identity.status,200);
 assert.deepEqual(await identity.json(),{identified:true,username:bot});
 assert.deepEqual(calls,["getMe"]);
 calls.length=0;
 assert.equal((await telegramSetup(req(),{},deps)).status,404);
 assert.equal((await telegramSetup(req(),{...env,TELEGRAM_SETUP_EXPIRES_AT:String(t-1)},deps)).status,404);
 assert.equal((await telegramSetup(new Request(url,{method:"POST"}),env,deps)).status,403);
 assert.equal(calls.length,0);
 const ok=await telegramSetup(req(),env,deps);assert.equal(ok.status,200);
 const response=await ok.text();assert.doesNotMatch(response,new RegExp(secret+"|"+token));assert.equal(JSON.parse(response).verified,true);
 assert.deepEqual(calls.slice(0,4),["getMe","getWebhookInfo","setWebhook","setChatMenuButton"]);
 calls.length=0;hook="https://different.invalid/webhook";
 assert.equal((await telegramSetup(req(),env,deps)).status,409);
 assert.deepEqual(calls,["getMe","getWebhookInfo"]);
});

test("health uses only read-only bot methods, caches results and never exposes credentials",async t=>{
 const {onRequestGet}=await import("../functions/api/health.js");
 const env={TELEGRAM_BOT_TOKEN:token,TELEGRAM_WEBHOOK_SECRET:secret};
 const calls:string[]=[];
 t.mock.method(globalThis,"fetch",async(url:string)=>{
  const method=new URL(url).pathname.split("/").pop()!;
  calls.push(method);
  return Response.json({ok:true,result:method==="getMe"?{is_bot:true,username:"EmorvaBot"}:
   method==="getWebhookInfo"?{url:root+"/api/telegram/webhook",allowed_updates:["message","callback_query"]}:
    {type:"web_app",web_app:{url:root+"/app"}}});
 });
 const check=async(host:string)=>await (await onRequestGet({env,request:new Request(host+"/api/health?telegram=1")})).json();
 assert.equal((await check("https://test.example")).telegram,undefined);
 const result=await check(root);
 assert.deepEqual(result.telegram,{identity:true,webhook:true,menu:true,recentDeliveryError:false});
 assert.equal(result.creditCheckoutEnabled,false);
 assert.ok(!JSON.stringify(result).includes(token));
 await check(root);
 assert.deepEqual(calls,["getMe","getWebhookInfo","getChatMenuButton"]);
});

test("an unavailable menu preserves the bot and webhook checks without exposing provider error bodies",async t=>{
 const {onRequestGet}=await import("../functions/api/health.js");
 const now=Date.now();
 t.mock.method(Date,"now",()=>now+400000);
 t.mock.method(globalThis,"fetch",async(url:string,opts:RequestInit)=>{
  assert.equal(opts.body,"{}");
  if(url.endsWith("getChatMenuButton"))return new Response(token,{status:401});
  return Response.json({ok:true,result:url.endsWith("getMe")?{is_bot:true,username:"EmorvaBot"}:{url:root+"/api/telegram/webhook"}});
 });
 const result=await (await onRequestGet({env:{TELEGRAM_BOT_TOKEN:token},request:new Request(root+"/api/health?telegram=1")})).json();
 assert.deepEqual(result.telegram,{identity:true,webhook:true,menu:null,recentDeliveryError:false,issues:[null,null,"unauthorized"]});
});
