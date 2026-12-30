import {onRequestPost as bundle} from "../functions/api/introduction-contacts.js";
import {onRequestGet as introView,onRequestPost as introConfirm} from "../functions/api/intro-exchange.js";
import assert from "node:assert/strict";
import {createHmac,randomUUID} from "node:crypto";
import {readFileSync} from "node:fs";
import test from "node:test";
import {createScanner} from "../providers/media-scan/index.mjs";
import {boot,prepare,person} from "./helpers/website-fixture.js";
import {createWebsitePaidFlow} from "../functions/_lib/website-paid-flow.js";
import {issueHandoff,redeemHandoff,webCookie} from "../functions/_lib/telegram-web-session.js";
import {seal} from "../functions/_lib/private.js";
import {onRequestGet as inbox,onRequestPost as invite} from "../functions/api/introductions.js";
import {onRequestPost as decision} from "../functions/api/introduction-decision.js";
import {onRequestPost as legacyDecision} from "../functions/api/intro-decision.js";
import {onRequestGet as contact,onRequestPost as consent} from "../functions/api/contact-consent.js";
import {onRequestPost as savePrivate} from "../functions/api/private-profile.js";
import {onRequestGet as media,onRequestPost as updateMedia} from "../functions/api/profile-media.js";
import {onRequestGet as preview,onRequestPost as review} from "../functions/api/media-moderation.js";
import {onRequestPost as checkout} from "../functions/api/website-checkout.js";
import {onRequestGet as receipt} from "../functions/api/connection-receipt.js";

const origin="https://emorva.example";
const files=["telegram-web-session","free-availability","telegram-media-consent","profile-media-moderation","member-blocking","member-media-scan","member-media-withdrawal"];
const mime="image/png",png=new Uint8Array([137,80,78,71,13,10,26,10,0,1,2,3]);
const mac=(key,value)=>createHmac("sha256",key).update(value).digest();

async function setup(t){
 const {raw,env,flow:setupFlow}=boot();
 t.after(()=>raw.close());
 for(const file of files)raw.exec(readFileSync(new URL("../database/staged/"+file+".sql",import.meta.url),"utf8"));
 await prepare(raw,setupFlow);
 const objects=new Map();
 Object.assign(env,{
  TELEGRAM_WEB_SIGNIN_ENABLED:"true",TELEGRAM_BOT_TOKEN:"synthetic-token",
  WEBSITE_CONNECTIONS_ENABLED:"true",WEBSITE_CONTACT_RELEASE_ENABLED:"true",MEMBER_BLOCKING_GUARDS_REQUIRED:"true",
  FREE_AVAILABILITY_ENABLED:"true",OPERATIONS_ROLES_ENABLED:"true",MEDIA_MODERATION_ENABLED:"true",
  MEDIA_MODERATION_PLAYBACK_ENABLED:"true",MEMBER_MEDIA_ENABLED:"true",
  PROFILE_MEDIA:{
   async put(key,bytes,{httpMetadata}){const entry={etag:randomUUID(),size:bytes.byteLength,httpMetadata,bytes};objects.set(key,entry);return entry;},
   async head(key){return objects.get(key)||null;},
   async get(key,{onlyIf,range}){const entry=objects.get(key);if(entry?.etag!==onlyIf.etagMatches)return null;return {...entry,body:range?entry.bytes.slice(range.offset,range.offset+range.length):entry.bytes};},
   async delete(key){objects.delete(key);}
  },
  PROFILE_MEDIA_SCANNER:{async fetch(req){
   assert.equal(new URL(req.url).pathname,"/v1/scan");
   assert.equal(req.signal.aborted,false);
   assert.equal(req.headers.get("content-type"),mime);
   assert.deepEqual(new Uint8Array(await req.arrayBuffer()),png);
   return new Response(null,{status:204});
  }}
 });
 const member=(tg,adult=true)=>{
  const id=randomUUID();
  raw.prepare("INSERT INTO members(id,telegram_user_id,status,adult_assurance_status) VALUES(?,?,'active',?)").run(id,String(tg),adult?"passed":"unverified");
  raw.prepare("INSERT INTO member_profiles(member_id,public_name,age_years,city,visibility,permits_invites) VALUES (?,'Private fixture',30,'Lagos','discovery',1)").run(id);
  raw.prepare("INSERT INTO member_intents(member_id,intent_id) VALUES (?,'fwb')").run(id);
  assert.equal(Boolean(raw.prepare("SELECT 1 FROM member_free_availability WHERE member_id=? AND ends_at>unixepoch()").get(id)),adult);
  return id;
 };
 const owner=member(17),peer=member(18),outsider=member(19),reviewer=member(20,false);
 raw.prepare("INSERT INTO staged_operations_roles(member_id,role,granted_by) VALUES (?,'trust_safety','founder')").run(reviewer);
 raw.prepare("INSERT INTO referral_credit_members(member_id,agent_id) VALUES (?,'agent')").run(owner);
 raw.prepare("INSERT INTO referral_credit_allocations(id,lot_id,agent_id,recipient_id,sale_reference,units) VALUES ('pilot-allocation','lot','agent',?,'PILOT-TEST-001',6500)").run(owner);
 const website=async tg=>{const {code,pin}=await issueHandoff(env,String(tg));return {cookie:webCookie(await redeemHandoff(env,code,pin)).split(";")[0]};};
 const a=await website(17),b=await website(18),c=await website(19),r=await website(20);
 const mini=tg=>{
  const q=new URLSearchParams({auth_date:String(Math.floor(Date.now()/1000)),user:JSON.stringify({id:tg})});
  q.set("hash",mac(mac("WebAppData",env.TELEGRAM_BOT_TOKEN),[...q].sort().map(field=>field.join("=")).join("\n")).toString("hex"));
  return {authorization:"tma "+q.toString()};
 };
 const run=async(fn,auth,body,suffix="",headers={})=>fn({env,request:new Request(origin+"/api/fixture"+suffix,{
  method:body===undefined?"GET":"POST",
  headers:{origin,...auth,...(body===undefined||body instanceof FormData?{}:{"content-type":"application/json"}),...headers},
  body:body===undefined||body instanceof FormData?body:JSON.stringify(body)
 })});
 const introductions=()=>run(invite,a,{recipientId:peer,intent:"fwb"});
 const accepted=async()=>{const {id}=await (await introductions()).json();assert.ok(id);assert.equal((await run(decision,b,{id,decision:"accept"})).status,200);return id;};
 const storePhone=async(id,value)=>{
  const email=await seal(env,"test@example.test"),phone=await seal(env,value);
  raw.prepare("INSERT INTO member_private_contacts(member_id,email_encrypted,email_iv,phone_encrypted,phone_iv) VALUES (?,?,?,?,?)").run(id,email.encrypted,email.iv,phone.encrypted,phone.iv);
 };
 return {raw,env,flow:createWebsitePaidFlow(env),objects,owner,peer,outsider,a,b,c,r,run,mini,introductions,accepted,storePhone};
}

async function pay(env,run,a,connectionId){
 Object.assign(env,{WEBSITE_CHECKOUT_ENABLED:"true",WEBSITE_CREDIT_RECEIPTS_ENABLED:"true"});
 const quote=await (await run(checkout,a,{action:"quote",connectionId})).json();
 const input={action:"settle",confirmed:true,connectionId,quoteId:quote.quoteId};
 assert.equal((await (await run(checkout,a,input)).json()).state,"completed");
 return input;
}

function form(bytes=png){
 const data=new FormData();
 data.append("file",new File([bytes],"synthetic.png",{type:mime}));
 return data;
}

test("standalone request is peer-directed, replay-safe, withdrawable and separate from Mini App actions",async t=>{
 const {raw,env,a,b,c,peer,mini,run,introductions}=await setup(t);
 const sends=[];
 const fetch=t.mock.method(globalThis,"fetch",async(_url,options)=>{sends.push(JSON.parse(options.body));return new Response("{}");});
 env.TELEGRAM_MEMBER_NOTIFICATIONS_ENABLED="true";
 raw.prepare("INSERT INTO staged_website_notification_optins(member_id) VALUES (?)").run(peer);
 const [first,replay]=await Promise.all([introductions(),introductions()]);
 assert.equal(first.status,200);
 const requested=await first.json();
 assert.equal(requested.websiteCheckout,true);
 assert.equal((await replay.json()).id,requested.id);
 assert.equal(raw.prepare("SELECT count(*) n FROM staged_website_connections").get().n,1);
 assert.equal(fetch.mock.callCount(),1);
 assert.equal(sends[0].chat_id,"18");
 assert.match(sends[0].text,/Open Requests in Emorva/);
 const {id}=requested;
 assert.equal((await run(inbox,b)).status,200);
 assert.equal((await (await run(inbox,b)).json()).requests[0].websiteCheckout,true);
 assert.deepEqual((await (await run(inbox,mini(18))).json()).requests,[]);
 assert.equal((await run(decision,c,{id,decision:"accept"})).status,409);
 assert.equal((await run(decision,mini(18),{id,decision:"accept"})).status,409);
 assert.equal((await run(legacyDecision,b,{id,action:"accept"})).status,404);
 const wrongSite=await run(decision,b,{id,decision:"accept"},"",{origin:"https://other.example"});
 assert.equal(wrongSite.status,403);
 assert.equal((await (await run(decision,b,{id,decision:"accept"})).json()).state,"pending_payment");
 assert.equal((await run(decision,b,{id,decision:"withdraw"})).status,200);
 const next=await (await introductions()).json();
 assert.notEqual(next.id,id);
 raw.prepare("UPDATE introduction_requests SET expires_at='2000-01-01' WHERE id=?").run(next.id);
 assert.equal((await run(decision,b,{id:next.id,decision:"accept"})).status,409);
 assert.notEqual((await (await introductions()).json()).id,next.id);
 assert.equal((await run(invite,a,{recipientId:peer,intent:"fwb"})).status,200);
});

test("the Pages invite, accepted quote, debit, receipt and bilateral consent share one connection",async t=>{
 const {raw,env,a,b,c,owner,peer,accepted,storePhone,run,mini}=await setup(t);
 Object.assign(env,{WEBSITE_CHECKOUT_ENABLED:"true",WEBSITE_CREDIT_RECEIPTS_ENABLED:"true"});
 const id=await accepted(),lookup="?introductionId="+id;
 await storePhone(owner,"+12025550101");
 await storePhone(peer,"+12025550102");
 const update=(who,approve)=>run(consent,who,{introductionId:id,approve});
 const read=async who=>(await run(contact,who,undefined,lookup)).json();
 assert.equal((await update(a,true)).status,200);
 assert.deepEqual(await read(a),{available:true,approved:true,contact:null});
 const quoteInput={action:"quote",connectionId:id};
 assert.equal((await run(checkout,b,quoteInput)).status,404);
 assert.equal((await run(checkout,mini(17),quoteInput)).status,401);
 const quote=await (await run(checkout,a,quoteInput)).json();
 assert.equal(quote.units,5000);
 const payment={action:"settle",connectionId:id,quoteId:quote.quoteId};
 assert.equal((await run(checkout,a,payment)).status,400);
 const paid=await (await run(checkout,a,{...payment,confirmed:true})).json();
 assert.equal(paid.state,"completed");
 const recovered=await (await run(receipt,a,undefined,"?id="+id)).json();
 assert.deepEqual(recovered,{state:"charged",receipt:paid.receipt});
 assert.equal((await run(receipt,b,undefined,"?id="+id)).status,404);
 assert.deepEqual(await read(a),{available:true,approved:true,contact:null});
 assert.deepEqual(await read(c),{available:false});
 assert.equal((await update(mini(18),true)).status,404);
 assert.equal((await update(b,true)).status,200);
 assert.equal((await read(a)).contact,"+12025550102");
 assert.equal((await read(b)).contact,"+12025550101");
 assert.deepEqual(await read(mini(18)),{available:false});
 assert.equal((await run(contact,a,undefined,lookup)).headers.get("cache-control"),"private, no-store");
 assert.equal((await update(b,false)).status,200);
 assert.equal((await read(a)).contact,null);
 assert.equal((await update(b,true)).status,200);
 assert.equal((await run(savePrivate,b,{email:"test@example.test",phone:"+12025550103"})).status,200);
 assert.equal((await read(a)).contact,null,"replacing the phone retires consent for the old number");
 assert.equal((await read(b)).approved,false);
 assert.equal((await update(b,true)).status,200);
 assert.equal((await read(a)).contact,"+12025550103");
 raw.prepare("UPDATE members SET adult_assurance_status='failed' WHERE id=?").run(peer);
 assert.deepEqual(await read(a),{available:false});
});

test("private intake is gated and scanner failure never creates a media record",async t=>{
 const {raw,env,objects,a,r,run}=await setup(t);
 const scanner=env.PROFILE_MEDIA_SCANNER;
 delete env.PROFILE_MEDIA_SCANNER;
 assert.equal((await run(updateMedia,a,form())).status,404);
 env.PROFILE_MEDIA_SCANNER=scanner;
 assert.equal((await run(updateMedia,r,form())).status,403);
 assert.equal((await run(updateMedia,a,form(new Uint8Array([137,80,0,0])))).status,400);
 assert.equal((await run(updateMedia,a,form(),"",{origin:"https://other.example"})).status,403);
 env.PROFILE_MEDIA_SCANNER={async fetch(){return new Response(null,{status:422});}};
 assert.equal((await run(updateMedia,a,form())).status,422);
 env.PROFILE_MEDIA_SCANNER={async fetch(){throw new DOMException("timeout","TimeoutError");}};
 assert.equal((await run(updateMedia,a,form())).status,503);
 env.PROFILE_MEDIA_SCANNER={async fetch(){return new Response(null,{status:503});}};
 assert.equal((await run(updateMedia,a,form())).status,503);
 assert.equal(objects.size,0);
 assert.equal(raw.prepare("SELECT count(*) n FROM staged_member_media_scans").get().n,0);
});

test("scanned media stays quarantined until delegated review, then requires an owner grant for each current pair",async t=>{
 const {raw,env,objects,owner,peer,a,b,c,r,accepted,run,mini}=await setup(t);
 const id=await accepted(),lookup="?connectionId="+id;
 const uploaded=await run(updateMedia,a,form());
 assert.equal(uploaded.status,200);
 const {id:mediaId}=await uploaded.json(),key=owner+"/"+mediaId;
 const grant=(who,action)=>run(updateMedia,who,{action,connectionId:id,mediaId});
 const play=(who,extra={})=>run(media,who,undefined,lookup+"&play="+mediaId,extra);
 assert.equal(raw.prepare("SELECT audience FROM profile_media WHERE id=?").get(mediaId).audience,"hidden");
 assert.equal((await grant(a,"share")).status,409);
 assert.equal((await play(b)).status,404);
 assert.equal((await run(preview,c,undefined,"?preview="+mediaId)).status,403);
 assert.equal((await run(preview,r,undefined,"?preview="+mediaId)).status,200);
 assert.equal((await run(review,r,{id:mediaId,decision:"approve",reviewed:true})).status,200);
 assert.equal(raw.prepare("SELECT audience FROM profile_media WHERE id=?").get(mediaId).audience,"hidden");
 assert.equal((await play(b)).status,404);
 assert.equal((await grant(a,"share")).status,409,"approved media still requires payment");
 await pay(env,run,a,id);
 assert.equal((await grant(b,"share")).status,409);
 assert.equal((await grant(a,"share")).status,200);
 assert.equal((await grant(a,"share")).status,200);
 const listed=await (await run(media,b,undefined,lookup)).json();
 assert.deepEqual(listed.incoming.map(item=>item.id),[mediaId]);
 assert.doesNotMatch(JSON.stringify(listed),/storage|etag|telegram|member/);
 assert.equal((await play(c)).status,404);
 assert.equal((await play(mini(18))).status,404);
 const partial=await play(b,{range:"bytes=0-3"});
 assert.equal(partial.status,206);
 assert.equal(partial.headers.get("content-range"),"bytes 0-3/12");
 assert.deepEqual(new Uint8Array(await partial.arrayBuffer()),png.slice(0,4));
 assert.equal((await play(b,{range:"bytes=0-1,3-4"})).status,416);
 const original=objects.get(key).etag;
 objects.get(key).etag="different";
 assert.equal((await play(b)).status,404);
 objects.get(key).etag=original;
 assert.equal((await grant(a,"revoke")).status,200);
 assert.equal((await play(b)).status,404);
 assert.equal((await grant(a,"share")).status,200);
 const get=env.PROFILE_MEDIA.get.bind(env.PROFILE_MEDIA);
 env.PROFILE_MEDIA.get=async (...args)=>{
  const result=await get(...args);
  raw.prepare("INSERT INTO member_blocks(blocker_id,blocked_id) VALUES (?,?)").run(peer,owner);
  return result;
 };
 assert.equal((await play(b)).status,404);
 raw.prepare("DELETE FROM member_blocks WHERE blocker_id=? AND blocked_id=?").run(peer,owner);
 assert.equal((await grant(a,"share")).status,409);
 assert.equal((await play(b)).status,404);
});


test("the private scanner bridge feeds authenticated upload quarantine and delegated moderation",async t=>{
 const {raw,env,objects,owner,a,c,r,run}=await setup(t);
 const scannerEnv={SCANNER_ENDPOINT:"https://scan.fixture.example/check",SCANNER_BEARER:"synthetic-scanner-token"};
 const calls=[];
 let upstream=422;
 const scanner=createScanner(async (target,options)=>{
  const verifiedRequest={endpoint:target.href,method:options.method,redirect:options.redirect,headers:options.headers,
   bytes:new Uint8Array(await options.body.arrayBuffer()),objects:objects.size,signal:options.signal.aborted};
  calls.push(verifiedRequest);
  if(upstream==="timeout")throw new DOMException("synthetic scanner timeout","TimeoutError");
  return new Response(null,{status:upstream});
 });
 let bindingCalls=0;
 const serviceBinding={fetch(request){
  bindingCalls++;
  assert.equal(request.url,"https://scanner.internal/v1/scan");
  assert.deepEqual([...request.headers],[["content-type",mime]]);
  return scanner.fetch(request,scannerEnv);
 }};
 delete env.PROFILE_MEDIA_SCANNER;
 assert.equal((await run(updateMedia,a,form())).status,404);
 assert.equal(bindingCalls,0);
 env.PROFILE_MEDIA_SCANNER=serviceBinding;
 const rows=()=>raw.prepare("SELECT count(*) AS n FROM profile_media WHERE member_id=?").get(owner).n;
 const proofs=()=>raw.prepare("SELECT count(*) AS n FROM staged_member_media_scans").get().n;
 for(const [result,status] of [[422,422],[503,503],[200,503],[302,503],["timeout",503]]){
  upstream=result;
  assert.equal((await run(updateMedia,a,form())).status,status);
  assert.equal(objects.size,0);
  assert.equal(rows(),0);
  assert.equal(proofs(),0);
 }
 upstream=204;
 const upload=await run(updateMedia,a,form());
 assert.equal(upload.status,200);
 const {id,status}=await upload.json();
 const key=owner+"/"+id;
 assert.equal(status,"pending");
 assert.equal(objects.size,1);
 assert.ok(objects.has(key));
 assert.deepEqual({...raw.prepare("SELECT audience,moderation_status,storage_key FROM profile_media WHERE id=?").get(id)},
  {audience:"hidden",moderation_status:"pending",storage_key:key});
 assert.equal(raw.prepare("SELECT storage_etag FROM staged_member_media_scans WHERE media_id=?").get(id).storage_etag,objects.get(key).etag);
 assert.equal(bindingCalls,6);
 assert.equal(calls.length,6);
 for(const call of calls)assert.deepEqual(call,{endpoint:scannerEnv.SCANNER_ENDPOINT,method:"POST",redirect:"manual",
  headers:{"content-type":mime,authorization:"Bearer "+scannerEnv.SCANNER_BEARER},bytes:png,objects:0,signal:false});

 const queueItem={id,decision:"approve",reviewed:true};
 assert.equal((await run(review,r,queueItem)).status,409,"a scan cannot substitute for opening the exact object");
 assert.equal((await run(preview,c,undefined,"?preview="+id)).status,403);
 const viewed=await run(preview,r,undefined,"?preview="+id);
 assert.equal(viewed.status,200);
 assert.deepEqual(new Uint8Array(await viewed.arrayBuffer()),png);
 assert.equal((await run(review,r,queueItem)).status,200);
 assert.deepEqual({...raw.prepare("SELECT audience,moderation_status FROM profile_media WHERE id=?").get(id)},
  {audience:"hidden",moderation_status:"approved"});
});

test("the scanner deployment example has no public route",()=>{
 const config=readFileSync(new URL("../providers/media-scan/wrangler.toml.example",import.meta.url),"utf8");
 assert.match(config,/^workers_dev\s*=\s*false\s*$/m);
 assert.match(config,/^preview_urls\s*=\s*false\s*$/m);
 assert.doesNotMatch(config,/^\s*routes?\s*=/m);
});

test("only the owner can withdraw website media, even if screening is unavailable",async t=>{
 const {raw,env,objects,owner,a,b,c,r,accepted,run,mini}=await setup(t);
 const connectionId=await accepted(),lookup="?connectionId="+connectionId;
 await pay(env,run,a,connectionId);
 const {id:mediaId}=await (await run(updateMedia,a,form())).json();
 assert.equal((await run(preview,r,undefined,"?preview="+mediaId)).status,200);
 assert.equal((await run(review,r,{id:mediaId,decision:"approve",reviewed:true})).status,200);
 assert.equal((await run(updateMedia,a,{action:"share",connectionId,mediaId})).status,200);
 const play=()=>run(media,b,undefined,lookup+"&play="+mediaId);
 assert.equal((await play()).status,200);
 const withdraw=auth=>run(updateMedia,auth,{action:"withdraw",mediaId});
 assert.equal((await withdraw(a)).status,404);
 env.MEMBER_MEDIA_WITHDRAWAL_ENABLED="true";
 const before=await (await run(media,a)).json();
 assert.equal(before.media.find(item=>item.id===mediaId).can_withdraw,1);
 for(const wrong of [b,c,r,mini(17)])assert.equal((await withdraw(wrong)).status,404);
 assert.equal((await run(updateMedia,a,{action:"withdraw",mediaId},"",{origin:"https://other.example"})).status,403);
 const scanner=env.PROFILE_MEDIA_SCANNER;
 delete env.PROFILE_MEDIA_SCANNER;
 const attempts=await Promise.all([withdraw(a),withdraw(a)]);
 for(const response of attempts)assert.deepEqual(await response.json(),{withdrawn:true});
 assert.equal((await (await run(media,a)).json()).media.some(item=>item.id===mediaId),false);
 env.PROFILE_MEDIA_SCANNER=scanner;
 assert.equal((await play()).status,404);
 assert.equal((await run(updateMedia,a,{action:"share",connectionId,mediaId})).status,409);
 assert.ok(raw.prepare("SELECT revoked_at FROM staged_telegram_media_grants WHERE media_id=?").get(mediaId).revoked_at);
 assert.equal(raw.prepare("SELECT status FROM staged_media_moderation_audit WHERE media_id=?").get(mediaId).status,"approved","Preserve prior audit");
 assert.ok(objects.has(owner+"/"+mediaId),"Withdrawal alone does not erase retained evidence");
});

test("linked Mini App and website share requests but only the website can handle checkout",async t=>{
 const {raw,env,owner,peer,a,b,mini,run}=await setup(t);
 Object.assign(env,{TELEGRAM_ACCOUNT_LINK_ENABLED:"true",WEBSITE_CHECKOUT_ENABLED:"true",WEBSITE_CREDIT_RECEIPTS_ENABLED:"true",WEBSITE_TWO_PAYER_CHECKOUT_ENABLED:"true"});
 const input={recipientId:peer,intent:"fwb"};
 const {id}=await(await run(invite,mini(17),input)).json();
 assert.ok(id);
 assert.equal((await(await run(invite,a,input)).json()).id,id);
 for(const headers of [b,mini(18)]){
  const list=await(await run(inbox,headers)).json();
  assert.equal(list.requests[0].id,id);
  assert.equal(list.requests[0].checkoutMode,"two_payer");
  assert.equal(list.checkoutAvailable,headers===b);
 }
 assert.equal((await run(decision,mini(19),{id,decision:"accept"})).status,409);
 assert.equal((await run(decision,mini(18),{id,decision:"accept"})).status,200);
 assert.equal((await(await run(inbox,a)).json()).requests[0].state,"pending_payment");
 for(const action of ["quote","settle"]){
  assert.equal((await run(checkout,mini(17),{action,connectionId:id,confirmed:true})).status,401);
 }
 assert.equal(raw.prepare("SELECT COUNT(*) n FROM staged_web_connection_spends").get().n,0);
 assert.equal((await run(decision,mini(17),{id,decision:"cancel"})).status,200);
 assert.equal((await(await run(inbox,b)).json()).requests[0].state,"cancelled");
});

test("Mini App portrait goes only to the signed-in owner's private chat and website sees counts, never file handles",async t=>{
 const {raw,env,a,b,owner,mini,run}=await setup(t);
 raw.exec(readFileSync(new URL("../database/staged/telegram-profile-album.sql",import.meta.url),"utf8"));
 const {onRequestGet:get,onRequestPost:send}=await import("../functions/api/telegram/album.js");
 env.TELEGRAM_PROFILE_ALBUM_ENABLED="true";
 const jpeg=readFileSync(new URL("../public/assets/portrait.jpg",import.meta.url));
 let chat=17,mid=100,calls=0;
 t.mock.method(globalThis,"fetch",async(url,options)=>{
  calls++;
  assert.equal(options.body.get("chat_id"),"17");
  assert.equal(options.body.get("protect_content"),"true");
  const photo=url.endsWith("/sendPhoto");
  if(photo)assert.equal(options.body.get("photo").size,jpeg.length);
  return Response.json({ok:true,result:{chat:{type:"private",id:chat},message_id:++mid,...(photo?{photo:[{file_id:"private-handle",file_unique_id:"unique",file_size:jpeg.length}]}:{})}});
 });
 const upload=(auth,bytes=jpeg)=>send({env,request:new Request(origin+"/api/telegram/album",{method:"POST",headers:{...auth,origin,"content-type":"image/jpeg","content-length":String(bytes.length)},body:bytes})});
 assert.equal((await upload(a)).status,401);
 assert.equal((await upload({authorization:"tma false"})).status,401);
 // Private setup is available before verification. Sharing still requires approval.
 assert.equal((await run(send,mini(20),{action:"share",confirmed:true})).status,409);
 raw.exec("UPDATE members SET adult_assurance_status='failed' WHERE telegram_user_id='20'");
 assert.equal((await upload(mini(20))).status,403);
 assert.equal((await upload(mini(17),Buffer.alloc(200))).status,400);
 assert.equal(calls,0);
 chat=18;
 assert.equal((await upload(mini(17))).status,502);
 assert.equal(raw.prepare("SELECT count(*) n FROM telegram_profile_album_files").get().n,0);
 chat=17;
 const saved=await(await upload(mini(17))).json();
 assert.equal(saved.result,"saved");
 assert.equal(saved.shared,0);
 assert.equal((await(await upload(mini(17))).json()).result,"duplicate");
 const read=async auth=>await(await run(get,auth)).json();
 assert.deepEqual(await read(a),{linked:true,photos:1,videos:0,saved:1,shared:0});
 assert.equal((await read(b)).saved,0);
 raw.exec(readFileSync(new URL("../database/staged/telegram-album-upload-consent.sql",import.meta.url),"utf8"));
 env.TELEGRAM_ALBUM_UPLOAD_CONSENT_REQUIRED="true";
 assert.equal((await read(a)).uploadConsent,false);
 const before=calls;
 assert.equal((await upload(mini(17))).status,403);
 assert.equal(calls,before,"no portrait posted to Telegram without agreement");
 const web={...a,"x-emorva-album":"v1"};
 assert.equal((await upload(web)).status,403);
 assert.equal((await run(send,web,{action:"agree",confirmed:true})).status,200);
 assert.equal((await read(a)).uploadConsent,true);
 assert.equal((await (await upload(web)).json()).result,"duplicate");
 assert.equal((await run(send,web,{action:"share",confirmed:true})).status,403);
 assert.equal((await read(a)).shared,0);
 assert.equal((await read(a)).uploadConsent,true);
 assert.equal((await (await upload(mini(17))).json()).result,"duplicate");
 assert.equal((await run(send,mini(17),{action:"share"})).status,400);
 assert.equal((await run(send,mini(17),{action:"share",confirmed:true})).status,200);
 assert.equal((await read(a)).shared,1);
 assert.equal((await run(send,mini(17),{action:"private",confirmed:true})).status,200);
 assert.equal((await read(a)).shared,0);
});

test("two-stage introductions send only the consenting side and lock checkout until both confirm",async t=>{
 const {raw,env,a,b,c,owner,peer,mini,run}=await setup(t);
 for(const file of ["telegram-profile-album","website-intro-exchange","website-introduction-contacts"]){
  const schema=readFileSync(new URL("../database/staged/"+file+".sql",import.meta.url),"utf8");
  raw.exec(schema);raw.exec(schema);
 }
 Object.assign(env,{WEBSITE_INTRO_EXCHANGE_ENABLED:"true",WEBSITE_INTRODUCTION_CONTACTS_V1_ENABLED:"true",TELEGRAM_PROFILE_ALBUM_ENABLED:"true",WEBSITE_CHECKOUT_ENABLED:"true",WEBSITE_CREDIT_RECEIPTS_ENABLED:"true",TELEGRAM_ACCOUNT_LINK_ENABLED:"true"});
 const sent=[];
 t.mock.method(globalThis,"fetch",async(url,options)=>{
  const dest=new URL(url);assert.equal(dest.origin,"https://api.telegram.org");
  sent.push(JSON.parse(options.body));return Response.json({ok:true});
 });
 raw.prepare("INSERT INTO staged_website_notification_optins(member_id) VALUES(?),(?)").run(owner,peer);
 const media=raw.prepare("INSERT INTO telegram_profile_album_files(id,member_id,telegram_user_id,telegram_message_id,file_id,file_unique_id,media_type,share_nonce) VALUES(?,?,?,?,?,?,?,?)");
 media.run("a-photo",owner,"17",1,"photo-A","a-unique","photo","nonce-A");
 media.run("a-private",owner,"17",2,"private-A","a-private-unique","photo",null);
 media.run("b-video",peer,"18",1,"video-B","b-unique","video","nonce-B");
 media.run("b-photo",peer,"18",2,"photo-B","b-photo-unique","photo","nonce-B");
 raw.prepare("UPDATE member_profiles SET public_name=?,city=?,state_region=?,age_years=? WHERE member_id=?").run("Ada Test","Lagos","@private_handle",29,owner);
 raw.prepare("UPDATE member_profiles SET public_name=?,city=?,state_region=?,age_years=? WHERE member_id=?").run("Bisi Test","09012345678","Ogun",28,peer);
 const input={recipientId:peer,intent:"fwb"};
 assert.equal((await run(invite,a,input)).status,400);
 assert.equal((await run(invite,a,{...input,confirmIntroduction:false,shareIntroMedia:true})).status,400);
 assert.equal(sent.length,0);
 const start=await run(invite,a,{...input,confirmIntroduction:true,shareIntroMedia:true});
 assert.equal(start.status,200);const {id}=await start.json();
 assert.deepEqual(sent.filter(x=>x.photo||x.video).map(x=>[x.chat_id,x.photo||x.video,x.protect_content]),[["18","photo-A",true]]);
 assert.match(sent.find(x=>x.photo==="photo-A").caption,/Ada Test, 29\nLagos/);
 assert.doesNotMatch(sent.find(x=>x.photo==="photo-A").caption,/@private_handle/);
 assert.equal(sent.find(x=>x.photo==="photo-A").parse_mode,undefined);
 assert.equal((await run(invite,a,{...input,confirmIntroduction:true,shareIntroMedia:true})).status,200);
 assert.equal(sent.filter(x=>x.photo||x.video||x.media).length,1);
 const seen=async auth=>(await run(introView,auth,undefined,"?id="+id));
 assert.equal((await (await seen(a)).json()).details,null);
 assert.deepEqual(Object.keys((await (await seen(b)).json()).details).sort(),["age","city","name","region"]);
 assert.equal((await seen(c)).status,404);
 assert.equal((await run(introConfirm,a,{id,confirm:true})).status,409);
 assert.equal((await run(decision,b,{id,decision:"accept"})).status,400);
 assert.equal((await run(decision,b,{id,decision:"accept",confirmIntroduction:false,shareIntroMedia:true})).status,400);
 assert.equal(sent.filter(x=>x.photo||x.video||x.media).length,1);
 const yes=await run(decision,mini(18),{id,decision:"accept",confirmIntroduction:true,shareIntroMedia:true});
 assert.equal(yes.status,200);
 assert.equal((await yes.json()).state,"both_accepted");
 const album=sent.find(x=>Array.isArray(x.media));
 assert.equal(album.chat_id,"17");
 assert.equal(album.protect_content,true);
 assert.deepEqual(album.media.map(x=>[x.type,x.media]),[["video","video-B"],["photo","photo-B"]]);
 assert.match(album.media[0].caption,/Bisi Test, 28\nOgun/);
 assert.doesNotMatch(album.media[0].caption,/09012345678/);
 assert.equal(album.media[1].caption,undefined);
 assert.ok((await (await seen(a)).json()).details);
 assert.equal((await run(checkout,a,{connectionId:id,action:"quote"})).status,409);
 assert.throws(()=>raw.prepare("UPDATE introduction_requests SET state='pending_payment' WHERE id=?").run(id),/Both participants/);
 assert.equal((await (await run(introConfirm,a,{id,confirm:true})).json()).state,"both_accepted");
 assert.equal((await run(checkout,a,{connectionId:id,action:"quote"})).status,409);
 assert.equal((await run(introConfirm,c,{id,confirm:true})).status,409);
 assert.equal((await (await run(introConfirm,b,{id,confirm:true})).json()).state,"pending_payment");
 assert.equal((await run(checkout,a,{connectionId:id,action:"quote"})).status,409);
 assert.equal((await run(bundle,a,{introductionId:id,share:true,contacts:{telegram:"ada_fixture"}})).status,200);
 assert.equal((await run(checkout,a,{connectionId:id,action:"quote"})).status,409);
 assert.equal((await run(bundle,b,{introductionId:id,share:true,contacts:{snapchat:"tunde.fixture"}})).status,200);
 assert.equal((await run(checkout,a,{connectionId:id,action:"quote"})).status,200);
 assert.equal((await (await run(introConfirm,a,{id,confirm:true})).json()).state,"pending_payment");
 assert.equal(raw.prepare("SELECT count(*) n FROM staged_intro_final_consents").get().n,2);
 assert.equal(raw.prepare("SELECT count(*) n FROM staged_web_connection_spends").get().n,0);
 assert.equal((await run(decision,b,{id,decision:"withdraw"})).status,200);
 assert.equal((await seen(a)).status,404);
 assert.equal((await run(checkout,a,{connectionId:id,action:"quote"})).status,409);
});
