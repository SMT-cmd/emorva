import assert from "node:assert/strict";
import test from "node:test";
import {createHmac} from "node:crypto";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {describeBalance,onRequestGet} from "../functions/api/connection-quote.js";
import {onRequestPost} from "../functions/api/telegram/webhook.js";

test("credits report a shortfall without inferring a naira or Stars conversion",()=>{
 assert.deepEqual(describeBalance(5,10),{state:"top_up_required",shortfall:5});
 assert.deepEqual(describeBalance(10,10),{state:"balance_sufficient",shortfall:0});
 for(const price of [undefined,null,0,-1,12.5,NaN])
  assert.deepEqual(describeBalance(20,price),{state:"pricing_unavailable",shortfall:null});
});

test("Telegram Friends with benefits offers a matching category link and never initiates payment",async()=>{
 const original=globalThis.fetch;
 const calls:{method:string;body:any}[]=[];
 globalThis.fetch=async (url,init)=>{
   calls.push({method:String(url).split("/").at(-1)!,body:JSON.parse(String(init?.body))});
   return Response.json({ok:true,result:true});
 };
 try{
  const env={TELEGRAM_BOT_TOKEN:"synthetic_token",TELEGRAM_WEBHOOK_SECRET:"synthetic_secret"};
  const update={callback_query:{id:"q",from:{id:1},message:{chat:{type:"private",id:1}},data:"intent:fwb"}};
  const r=await onRequestPost({env,request:new Request("https://emorva.pages.dev/api/telegram/webhook",{method:"POST",headers:{"X-Telegram-Bot-Api-Secret-Token":env.TELEGRAM_WEBHOOK_SECRET},body:JSON.stringify(update)})});
  assert.equal(r.status,200);
  assert.deepEqual(calls.map(call=>call.method),["answerCallbackQuery","sendMessage"]);
  assert.doesNotMatch(calls[1].body.text,/₦|5,000|invoice|checkout/i);
  assert.match(calls[1].body.text,/No payment is due now/);
  assert.equal(calls[1].body.reply_markup.inline_keyboard[0][0].web_app.url,"https://emorva.afrinethub.com.ng/app?intent=fwb");
 }finally{globalThis.fetch=original;}
});

test("fee review only shows live mutual requests to the payer and keeps balances separate",async()=>{
 const db=new DatabaseSync(":memory:");
 try{
  db.exec(readFileSync(new URL("../database/schema.sql",import.meta.url),"utf8"));
  db.exec("INSERT INTO members(id,telegram_user_id,status,adult_assurance_status) VALUES('alice','101','active','passed'),('bob','102','active','passed')");
  const id="aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
  db.prepare("INSERT INTO introduction_requests(id,requester_id,recipient_id,intent_id,state,requester_approved_at,recipient_approved_at,expires_at) VALUES(?,'alice','bob','fwb','both_accepted',datetime('now'),datetime('now'),?)").run(id,new Date(Date.now()+3600000).toISOString());
  db.exec("INSERT INTO wallets(id,member_id,kind,currency,balance,reserved) VALUES('one','alice','connection_web','WEB_CREDIT',10,2),('two','alice','connection_telegram','XTR',3,1)");
  const token="synthetic-test-only";
  const env={TELEGRAM_BOT_TOKEN:token,DB:{prepare(sql:string){
    assert.match(sql,/^SELECT /);
    return {bind(...values:string[]){return {first:async()=>db.prepare(sql).get(...values)}}};
  }}};
  const req=(userId:number,channel:string)=>{
   const d={auth_date:String(Math.floor(Date.now()/1000)),user:JSON.stringify({id:userId})};
   const k=createHmac("sha256","WebAppData").update(token).digest();
   const hash=createHmac("sha256",k).update(Object.entries(d).sort().map(([key,value])=>key+"="+value).join("\n")).digest("hex");
   return new Request("https://emorva.pages.dev/api/connection-quote?id="+id+"&channel="+channel,{headers:{authorization:"tma "+new URLSearchParams({...d,hash})}});
  };
  assert.equal((await onRequestGet({env,request:req(102,"web")})).status,404);
  const web=await (await onRequestGet({env,request:req(101,"web")})).json();
  const tg=await (await onRequestGet({env,request:req(101,"telegram")})).json();
  assert.deepEqual([web.currency,web.availableBalance,tg.currency,tg.availableBalance],["WEB_CREDIT",8,"XTR",2]);
  assert.deepEqual([web.guidePriceNgn,tg.required,tg.paymentEnabled],[5000,null,false]);
  db.exec("UPDATE members SET adult_assurance_status='failed' WHERE id='bob'");
  assert.equal((await onRequestGet({env,request:req(101,"web")})).status,404);
 }finally{db.close();}
});
