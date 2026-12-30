import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {boot,prepare} from "./helpers/website-fixture.js";
import {onRequestPost as webhook} from "../functions/api/telegram/webhook.js";
import {deliverTelegramAlbum,queueTelegramAlbum} from "../functions/_lib/telegram-album.js";

const id="cc2c9551-00af-4d16-8201-5522854f9200";
const setup=async(t)=>{
 const {raw,env,flow}=boot();
 t.after(()=>raw.close());
 for(const file of ["telegram-media-consent","member-blocking","telegram-profile-album","telegram-album-upload-consent"]){
  const schema=readFileSync(new URL("../database/staged/"+file+".sql",import.meta.url),"utf8");
  raw.exec(schema);
  raw.exec(schema);
 }
 await prepare(raw,flow);
 raw.exec("UPDATE members SET telegram_user_id='10102' WHERE id='ada'; INSERT INTO staged_website_notification_optins VALUES('ada')");
 Object.assign(env,{TELEGRAM_PROFILE_ALBUM_ENABLED:"true",MEMBER_BLOCKING_GUARDS_REQUIRED:"true",TELEGRAM_BOT_TOKEN:"test-token",TELEGRAM_WEBHOOK_SECRET:"test-secret"});
 const calls=[];
 let send=()=>new Response('{"ok":true}');
 t.mock.method(globalThis,"fetch",async (url, options)=>{
  assert.equal(new URL(url).origin,"https://api.telegram.org");
  const method=new URL(url).pathname.split("/").at(-1);
  calls.push({method,payload:JSON.parse(options.body)});
  return send(method,calls.at(-1).payload);
 });
 function update(message,secret=env.TELEGRAM_WEBHOOK_SECRET,callback){
  return webhook({env,request:new Request("https://emorva.example/api/telegram/webhook",{
   method:"POST",headers:{"content-type":"application/json","X-Telegram-Bot-Api-Secret-Token":secret},
   body:JSON.stringify(callback?{callback_query:callback}:{message}),
  })});
 }
 const agree=(chatId,from,data)=>update(undefined,env.TELEGRAM_WEBHOOK_SECRET,{id:"fixture-callback",message:{chat:{type:"private",id:chatId}},from:{id:from},data});
 function message(sender,mid,data){
  return {chat:{type:"private",id:sender},from:{id:sender},message_id:mid,...data};
 }
 const text=(sender,mid,text)=>update(message(sender,mid,{text}));
 const photo=(sender,mid,key,extra)=>update(message(sender,mid,{photo:[{file_id:"thumb",file_unique_id:"thumb",file_size:10},{file_id:key,file_unique_id:key+"-uniq",file_size:100}],...extra}));
 const video=(sender,mid,key)=>update(message(sender,mid,{video:{file_id:key,file_unique_id:key+"-uniq",file_size:100,duration:30}}));
 const queue=scope=>queueTelegramAlbum(env,{connectionId:id,scope}).run();
 const drain=scope=>deliverTelegramAlbum(env,{connectionId:id,scope});
 const request=()=>raw.prepare("INSERT INTO introduction_requests(id,requester_id,recipient_id,intent_id,state,requester_approved_at,expires_at) VALUES(?,'ada','tunde','fwb','requested',datetime('now'),datetime('now','+1 hour'))").run(id);
 const track=()=>raw.prepare("INSERT INTO staged_website_connections VALUES(?)").run(id);
 const accept=()=>raw.exec("UPDATE introduction_requests SET state='pending_payment',recipient_approved_at=datetime('now')");
 const sent=()=>calls.filter(c=>c.method!=="sendMessage");
 const pay=async()=>{
  raw.exec("INSERT INTO referral_credit_allocations(id,lot_id,agent_id,recipient_id,sale_reference,units) VALUES ('alloc','lot','agent','ada','TEST-SALE-17',6500)");
  const actor={channel:"website",memberId:"ada"};
  const {quoteId}=await flow.quote(actor,id);
  assert.equal((await flow.settle(actor,{connectionId:id,quoteId})).state,"completed");
 };
 return {raw,env,pay,calls,sent,update,agree,message,text,photo,video,queue,drain,request,track,accept,mockSend:fn=>{send=fn;}};
};

test("pending members can save private album files but cannot share them",async t=>{
 const a=await setup(t);
 a.raw.exec("UPDATE members SET status='pending',adult_assurance_status='unverified' WHERE id='ada'");
 await a.photo(10102,6,"draft");
 await a.text(10102,7,"/sharealbum");
 assert.equal(a.raw.prepare("SELECT count(*) n FROM telegram_profile_album_files WHERE member_id='ada' AND share_nonce IS NULL").get().n,1);
 assert.equal(a.sent().length,0);
});
test("private upload requires the signed bot, linked owner and retrieved assurance; type cap and replay are enforced",async t=>{
 const a=await setup(t);
 assert.equal((await a.update(a.message(10102,2,{photo:[{file_id:"spoof",file_unique_id:"u",file_size:100}]}),"wrong-secret")).status,403);
 await a.photo(10102,3,"forwarded",{forward_origin:{type:"user"}});
 await a.photo(10102,4,"group",{chat:{type:"group",id:10102}});
 await a.photo(10102,5,"wrong-user",{from:{id:10101}});
 await a.photo(10105,3,"unlinked");
 await a.photo(10102,6,"one");
 await a.photo(10102,6,"one");
 for(let n=1;n<7;n++)await a.photo(10102,10+n,"p"+n);
 await a.video(10102,20,"v");
 assert.deepEqual(a.raw.prepare("SELECT media_type, count(*) AS n,count(share_nonce) AS shared FROM telegram_profile_album_files GROUP BY media_type ORDER BY media_type").all().map(x=>({...x})),
  [{media_type:"photo",n:5,shared:0},{media_type:"video",n:1,shared:0}]);
 assert.match(a.calls.at(-1).payload.text,/Saved privately/);
 await a.text(10102,21,"/sharealbum");
 assert.equal(a.raw.prepare("SELECT count(*) AS n FROM telegram_profile_album_files WHERE share_nonce IS NOT NULL").get().n,6);
 assert.equal(a.sent().length,0);
 a.raw.exec("UPDATE members SET adult_assurance_status='failed' WHERE id='ada'");
 await a.video(10102,22,"failed");
 assert.match(a.calls.at(-1).payload.text,/Check your Telegram link/);
 await a.text(10102,23,"/clearalbum");
 assert.equal(a.raw.prepare("SELECT count(*) AS n FROM telegram_profile_album_files").get().n,0);
 a.raw.exec("UPDATE members SET adult_assurance_status='passed' WHERE id='ada'");
 await a.photo(10102,6,"one");
 assert.equal(a.raw.prepare("SELECT count(*) AS n FROM telegram_profile_album_files").get().n,0);
});

test("saves only a consent snapshot and sends protected media only in the correct order and direction",async t=>{
 const a=await setup(t);
 await a.photo(10102,4,"ada-photo");
 await a.video(10102,5,"ada-video");
 await a.text(10102,6,"/sharealbum");
 await a.photo(10102,7,"later-private");
 await a.photo(10101,4,"tunde-photo");
 await a.text(10101,5,"/sharealbum");
 a.request();
 assert.equal((await a.queue("preview")).meta.changes,0,"non-website introductions do not grant an album");
 a.track();
 assert.equal((await a.queue("mutual")).meta.changes,0,"before accepting no recipient album");
 assert.equal((await a.queue("preview")).meta.changes,1);
 await a.text(10102,6,"/sharealbum"); // duplicate webhook cannot change existing grants
 assert.equal((await a.drain("preview")).state,"awaiting_payment");
 a.accept();
 assert.equal((await a.queue("mutual")).meta.changes,1);
 assert.equal((await a.drain("mutual")).state,"awaiting_payment");
 assert.equal(a.sent().length,0);
 await a.pay();
 const attempts=await Promise.all([a.drain("preview"),a.drain("preview")]);
 assert.ok(attempts.some(x=>x.sent===2));
 assert.ok(attempts.some(x=>x.state==="not_pending"));
 assert.deepEqual(a.sent(),[{method:"sendMediaGroup",payload:{
  chat_id:"10101",protect_content:true,media:[{type:"photo",media:"ada-photo"},{type:"video",media:"ada-video"}]
 }}]);
 assert.equal((await a.drain("mutual")).sent,1);
 assert.deepEqual(a.sent().at(-1),{method:"sendPhoto",payload:{chat_id:"10102",protect_content:true,photo:"tunde-photo"}});
});

test("queued delivery never bypasses block, link replacement, opt-out, rejection, expiry or lost age assurance",async t=>{
 for(const [name,mutate,state="revoked"] of [
  ["blocked",a=>a.raw.exec("INSERT INTO member_blocks(blocker_id,blocked_id) VALUES('tunde','ada')")],
  ["Telegram replaced",a=>a.raw.exec("UPDATE members SET telegram_user_id='999' WHERE id='tunde'"),"not_pending"],
  ["Telegram opt-out",a=>a.raw.exec("DELETE FROM staged_website_notification_optins WHERE member_id='tunde'")],
  ["invite permission withdrawn",a=>a.raw.exec("UPDATE member_profiles SET permits_invites=0 WHERE member_id='tunde'")],
  ["reversed",a=>a.raw.exec("INSERT INTO staged_web_credit_reversals(id,spend_id,reviewed_by,case_ref,reason) SELECT 'rev',id,'finance','REV-TEST','verified_error' FROM staged_web_connection_spends")],
  ["declined",a=>a.raw.exec("UPDATE introduction_requests SET state='declined'")],
  ["expired",a=>a.raw.exec("UPDATE introduction_requests SET expires_at='2000-01-01'")],
  ["age assurance lost",a=>a.raw.exec("UPDATE members SET adult_assurance_status='failed' WHERE id='tunde'")],
  ["owner removed sharing",async a=>{await a.text(10102,7,"/privatealbum"); await a.text(10102,8,"/sharealbum");}],
  ["album cleared",a=>a.text(10102,7,"/clearalbum")]
 ]){
  await t.test(name,async child=>{
   const a=await setup(child);
   await a.photo(10102,4,"ada-photo");
   await a.text(10102,5,"/sharealbum");
   a.request(); a.track();
   assert.equal((await a.queue("preview")).meta.changes,1);
   a.accept();await a.pay();
   await mutate(a);
   assert.deepEqual(await a.drain("preview"),{sent:0,state});
   assert.equal(a.sent().length,0);
  });
 }
});

test("missing guards disable the feature and ambiguous Telegram requests are not sent twice",async t=>{
 const a=await setup(t);
 await a.photo(10102,4,"ada-photo");
 await a.text(10102,5,"/sharealbum");
 a.request(); a.track();
 a.env.MEMBER_BLOCKING_GUARDS_REQUIRED="false";
 assert.equal(queueTelegramAlbum(a.env,{connectionId:id,scope:"preview"}),null);
 assert.deepEqual(await a.drain("preview"),{sent:0,state:"disabled"});
 a.env.MEMBER_BLOCKING_GUARDS_REQUIRED="true";
 await a.queue("preview");
 a.accept();await a.pay();
 a.mockSend(()=>{throw Error("connection reset after sending");});
 assert.deepEqual(await a.drain("preview"),{sent:0,state:"unknown"});
 assert.deepEqual(await a.drain("preview"),{sent:0,state:"not_pending"});
 assert.equal(a.sent().length,1);
});

test("upload agreement is required in Telegram and never saves pre-agreement media",async t=>{
 const a=await setup(t);
 a.env.TELEGRAM_ALBUM_UPLOAD_CONSENT_REQUIRED="true";
 let ready=20;
 a.mockSend((method,payload)=>Response.json(method==="sendMessage"&&payload.text.startsWith("Thanks.")?
  {ok:true,result:{message_id:ready++,chat:{type:"private",id:Number(payload.chat_id)}}}:{ok:true}));
 const count=()=>a.raw.prepare("SELECT count(*) AS n FROM telegram_profile_album_files").get().n;
 await a.photo(10102,4,"photo-before");
 assert.equal(count(),0);
 const agree=a.calls.at(-1).payload.reply_markup.inline_keyboard[0][0];
 assert.equal(agree.text,"Agree");
 await a.video(10102,18,"video-before");
 assert.equal(count(),0);
 assert.equal(a.calls.at(-1).payload.reply_markup.inline_keyboard[0][0].callback_data,agree.callback_data);
 await a.agree(10102,10101,agree.callback_data);
 await a.agree(10101,10101,agree.callback_data);
 assert.equal(a.raw.prepare("SELECT count(*) n FROM staged_telegram_album_upload_consent WHERE accepted_at IS NOT NULL").get().n,0);
 await a.agree(10102,10102,agree.callback_data);
 await a.agree(10102,10102,agree.callback_data);
 assert.equal(a.raw.prepare("SELECT accepted_after_message_id AS id FROM staged_telegram_album_upload_consent").get().id,20);
 await a.video(10102,18,"video-before");
 assert.equal(count(),0);
 assert.match(a.calls.at(-1).payload.text,/send it again/);
 await a.photo(10102,21,"photo-after");
 await a.video(10102,22,"video-after");
 assert.equal(count(),2);
 assert.equal(a.raw.prepare("SELECT count(*) AS n FROM telegram_profile_album_files WHERE share_nonce IS NOT NULL").get().n,0);
 a.raw.exec("UPDATE members SET telegram_user_id='333' WHERE id='ada'");
 assert.equal(a.raw.prepare("SELECT count(*) n FROM staged_telegram_album_upload_consent").get().n,0);
 await a.agree(333,333,agree.callback_data);
 await a.photo(333,30,"new-link-unapproved");
 assert.equal(count(),0);
});
