import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import test from "node:test";
import {binding} from "./helpers/d1-sqlite.js";
import {emailCookie,emailSession} from "../functions/_lib/email-signin.js";
import {onRequestGet,onRequestPost} from "../functions/api/founder-workspace.js";

const origin="https://emorva.example",endpoint=origin+"/api/founder-workspace";
const uuid=n=>"a1234567-1234-4abc-9def-"+String(n).padStart(12,"0");
const ids={first:uuid(1),later:uuid(2),video:uuid(3),ownWeb:uuid(4),otherWeb:uuid(5),badKey:uuid(6),noScan:uuid(7),withdrawn:uuid(8),pending:uuid(9),staleLink:uuid(10),earliestWeb:uuid(11),rejected:uuid(12),deleted:uuid(13),ownFounder:uuid(14)};
const founderSub="aa8aa11a-abab-4a11-9a11-aabbccdde011",ordinarySub="bb8bb22b-baba-4b22-8b22-bbccddeea022";
const founderMember="email:"+founderSub;
const jpg=Uint8Array.from([255,216,255,224,1,2,3,4]);
const mp4=Uint8Array.from([0,0,0,12,102,116,121,112,1,2,3,4]);
const fileData=new Map([["profile-first-ref",{bytes:jpg,unique:"unique-first",path:"photos/file_1.jpg",mime:"image/jpeg"}],["profile-video-ref",{bytes:mp4,unique:"unique-video",path:"videos/file_3.mp4",mime:"video/mp4"}]]);

async function setup(){
 const sql=new DatabaseSync(":memory:");
 for(const file of ["schema.sql","0002_member_features.sql","0003_connection_workflow.sql","staged/agent-credit-ledger.sql","staged/agent-applications.sql","staged/email-web-session.sql","staged/operations-roles.sql","staged/profile-media-moderation.sql","staged/web-credit-spending.sql","staged/website-paid-workflow.sql","staged/telegram-media-consent.sql","staged/member-blocking.sql","staged/member-media-scan.sql","staged/member-media-withdrawal.sql","staged/telegram-profile-album.sql"]){
  sql.exec(readFileSync(new URL("../database/"+file,import.meta.url),"utf8"));
 }
 const stored=new Map(),accesses=[];
 const env={DB:binding(sql),EMAIL_SIGNIN_ENABLED:"true",EMORVA_AUTH_URL:"https://fixture.supabase.co",EMORVA_AUTH_PUBLISHABLE_KEY:"sb_publishable_fixture",
  FOUNDER_SUPABASE_SIGNIN_ENABLED:"true",FOUNDER_SUPABASE_SUBJECT:founderSub,TELEGRAM_PROFILE_ALBUM_ENABLED:"true",MEMBER_BLOCKING_GUARDS_REQUIRED:"true",TELEGRAM_BOT_TOKEN:"test-only-token",
  MEDIA_MODERATION_ENABLED:"true",MEDIA_MODERATION_PLAYBACK_ENABLED:"true",PROFILE_MEDIA:{async get(key,{onlyIf,range}){
   accesses.push({key,onlyIf,range});
   const row=stored.get(key);
   if(!row||row.etag!==onlyIf.etagMatches)return null;
   const bytes=range?row.bytes.subarray(range.offset,range.offset+range.length):row.bytes;
   return {etag:row.etag,size:row.bytes.length,httpMetadata:{contentType:row.mime},body:new Response(bytes).body};
  }}};
 const session=async id=>emailCookie(await emailSession(env,{id,email:"fixture@example.test",email_confirmed_at:"2026-01-01"},{enroll:true})).split(";")[0];
 const founder=await session(founderSub),ordinary=await session(ordinarySub);
 sql.prepare("INSERT INTO staged_founder_roles(member_id) VALUES (?)").run(founderMember);
 // An unrelated granted role still cannot impersonate the configured founder.
 sql.prepare("INSERT INTO staged_founder_roles(member_id) VALUES (?)").run("email:"+ordinarySub);
 sql.exec("INSERT INTO members(id,status,adult_assurance_status,telegram_user_id) VALUES ('a','active','passed','101'),('b','active','passed','202'),('pending','pending','unverified','303'),('deleted','deleted','passed','404'); INSERT INTO member_profiles(member_id,public_name,gender,bio) VALUES ('a','Fixture Ada','female','private bio'),('b','Fixture Bayo','male','do not expose');");
 const album=(id,member,telegram,mid,file,unique,type)=>sql.prepare("INSERT INTO telegram_profile_album_files(id,member_id,telegram_user_id,telegram_message_id,file_id,file_unique_id,media_type) VALUES(?,?,?,?,?,?,?)").run(id,member,telegram,mid,file,unique,type);
 album(ids.first,"a","101",10,"profile-first-ref","unique-first","photo");
 album(ids.later,"a","101",20,"profile-later-ref","unique-later","photo");
 album(ids.video,"a","101",30,"profile-video-ref","unique-video","video");
 album(ids.staleLink,"a","999",1,"wrong-old-telegram-ref","old-unique","photo");
 album(ids.pending,"pending","303",1,"private-pending-ref","pending-unique","photo");
 album(ids.deleted,"deleted","404",1,"deleted-file-ref","deleted-unique","photo");
 function web(id,member,key,{scan=true,withdrawn=null,moderation="pending",date="2026-01-02"}={}){
  sql.prepare("INSERT INTO profile_media(id,member_id,media_type,audience,moderation_status,created_at,storage_key,mime_type,size_bytes,withdrawn_at) VALUES (?,?,'photo','hidden',?,?,?,'image/jpeg',?,?)").run(id,member,moderation,date,key,jpg.length,withdrawn);
  if(scan)sql.prepare("INSERT INTO staged_member_media_scans(media_id,storage_etag) VALUES(?,'verified-etag')").run(id);
  stored.set(key,{bytes:jpg,mime:"image/jpeg",etag:"verified-etag"});
 }
 web(ids.ownWeb,"a","a/"+ids.ownWeb);
 web(ids.otherWeb,"b","b/"+ids.otherWeb);
 web(ids.earliestWeb,"b","b/"+ids.earliestWeb,{date:"2026-01-01"});
 web(ids.badKey,"a","private-age-evidence/not-profile");
 web(ids.noScan,"a","a/"+ids.noScan,{scan:false});
 web(ids.withdrawn,"b","b/"+ids.withdrawn,{withdrawn:"2026-01-03",date:"2026-01-01"});
 web(ids.rejected,"a","a/"+ids.rejected,{moderation:"rejected"});
 const get=(query,cookie=founder,h={})=>onRequestGet({env,request:new Request(endpoint+"?"+query,{headers:{cookie,...h}})});
 const post=(data,cookie=founder,h={})=>onRequestPost({env,request:new Request(endpoint,{method:"POST",headers:{cookie,origin,"content-type":"application/json",...h},body:JSON.stringify(data)})});
 const directory=(cookie=founder,h={})=>get("memberPage=0&gender=all",cookie,h);
 const list=(id=ids.first,source="telegram",cookie=founder)=>get(new URLSearchParams({memberMedia:id,anchorSource:source}).toString(),cookie);
 const play=(anchor=ids.first,anchorSource="telegram",item=anchor,itemSource=anchorSource,cookie=founder,h={})=>get(new URLSearchParams({memberMedia:anchor,anchorSource,item,itemSource}).toString(),cookie,h);
 const flag=(id=ids.first,source="telegram",reason="policy_violation",cookie=founder,anchorId=ids.first,anchorSource="telegram",h={})=>post({action:"setMemberMediaFlag",anchorId,anchorSource,id,source,reason},cookie,h);
 return {sql,env,stored,accesses,founder,ordinary,get,post,directory,list,play,flag};
}

test("founder directory shows first legitimate profile photos, not IDs, unscanned files or age evidence",async t=>{
 const f=await setup();t.after(()=>f.sql.close());
 assert.equal((await f.directory("")).status,401);
 assert.equal((await f.directory(f.ordinary)).status,401);
 assert.equal((await f.directory(f.founder,{authorization:"tma ignored"})).status,401);
 assert.equal((await f.directory(f.founder,{"sec-fetch-site":"cross-site"})).status,403);
 const response=await f.directory();
 assert.equal(response.status,200);
 const result=await response.json();
 const a=result.members.find(m=>m.name==="Fixture Ada"),b=result.members.find(m=>m.name==="Fixture Bayo");
 assert.deepEqual(a.media,{count:4,photo:{source:"telegram",id:ids.first},anchor:{source:"telegram",id:ids.first}});
 assert.deepEqual(b.media,{count:2,photo:{source:"website",id:ids.earliestWeb},anchor:{source:"website",id:ids.earliestWeb}});
 assert.ok(result.members.some(m=>m.media.photo?.id===ids.pending));
 assert.doesNotMatch(JSON.stringify(result),/profile-first-ref|unique-video|private bio|wrong-old-telegram|not-profile|email:|telegram_user_id|memberId/);
 assert.equal(f.accesses.length,0,"directory does not fetch any object until a browser opens its thumbnail");
 const media=await (await f.list()).json();
 assert.deepEqual(media.items.map(x=>x.id),[ids.first,ids.later,ids.video,ids.ownWeb]);
 assert.ok(media.items.every(x=>!x.flag));
 assert.doesNotMatch(JSON.stringify(media),/profile-first-ref|unique-first|storageKey|memberId|storageEtag/);
 assert.equal((await f.list(ids.pending)).status,200);
 assert.equal((await f.list(ids.staleLink)).status,404);
 assert.equal((await f.list(ids.noScan,"website")).status,404);
 assert.equal((await f.list(ids.badKey,"website")).status,404);
 assert.equal((await f.list(ids.withdrawn,"website")).status,404);
 f.sql.exec("DROP TABLE telegram_profile_album_files");
 const fallback=await (await f.directory()).json();
 assert.equal(fallback.mediaUnavailable,true);
 assert.equal(fallback.members.length,result.members.length);
});

test("founder file preview is private, same-origin, range safe, scan scoped and revocation aware",async t=>{
 const f=await setup();t.after(()=>f.sql.close());
 assert.equal((await f.play(ids.first,"telegram",ids.ownWeb,"website",f.ordinary)).status,401);
 assert.equal((await f.play(ids.first,"telegram",ids.otherWeb,"website")).status,404);
 assert.equal((await f.play(ids.first,"telegram",ids.ownWeb,"website",f.founder,{"sec-fetch-site":"same-site"})).status,403);
 assert.equal((await f.play(ids.first,"telegram",ids.noScan,"website")).status,404);
 assert.equal((await f.play(ids.first,"telegram",ids.badKey,"website")).status,404);
 assert.equal(f.accesses.length,0);
 const part=await f.play(ids.first,"telegram",ids.ownWeb,"website",f.founder,{range:"bytes=1-3"});
 assert.equal(part.status,206);assert.equal(part.headers.get("content-range"),"bytes 1-3/8");
 assert.match(part.headers.get("cache-control"),/private, no-store/);
 assert.equal(part.headers.get("cross-origin-resource-policy"),"same-origin");
 assert.equal(part.headers.get("x-content-type-options"),"nosniff");
 assert.deepEqual(new Uint8Array(await part.arrayBuffer()),jpg.subarray(1,4));
 f.stored.get("a/"+ids.ownWeb).etag="changed-etag";
 assert.equal((await f.play(ids.first,"telegram",ids.ownWeb,"website")).status,404);
 f.stored.get("a/"+ids.ownWeb).etag="verified-etag";
 const former=f.env.PROFILE_MEDIA.get;
 f.env.PROFILE_MEDIA.get=async(...args)=>{
  const value=await former(...args);f.sql.prepare("DELETE FROM staged_founder_roles WHERE member_id=?").run(founderMember);return value;
 };
 assert.equal((await f.play(ids.first,"telegram",ids.ownWeb,"website")).status,401);
 assert.equal((await f.list()).status,401);
});

test("Telegram album downloads use stored refs and bounded validated files; cross-owner/cleared files are denied",async t=>{
 const f=await setup();t.after(()=>f.sql.close());
 const calls=[];
 let unsafe=false,clear=false,supportsRanges=false;
 t.mock.method(globalThis,"fetch",async(url,init)=>{
  calls.push({url:String(url),init});
  if(String(url).endsWith("/getFile")){
   const ref=JSON.parse(init.body).file_id,asset=fileData.get(ref);
   if(!asset)throw new Error("unexpected provider handle");
   if(clear)f.sql.prepare("DELETE FROM telegram_profile_album_files WHERE id=?").run(ids.first);
   return Response.json({ok:true,result:{file_unique_id:asset.unique,file_size:asset.bytes.length,file_path:unsafe?"../../secret.jpg":asset.path}});
  }
  const asset=[...fileData.values()].find(a=>String(url).endsWith(a.path));
  if(!asset)throw new Error("unexpected remote path");
  if(supportsRanges&&init.headers?.range){
   const parts=/^bytes=(\d+)-(\d+)$/.exec(init.headers.range);
   const start=Number(parts[1]),end=Number(parts[2]);
   return new Response(asset.bytes.subarray(start,end+1),{status:206,headers:{"content-type":asset.mime,"content-range":"bytes "+start+"-"+end+"/"+asset.bytes.length}});
  }
  return new Response(asset.bytes,{headers:{"content-type":asset.mime}});
 });
 assert.equal((await f.play(ids.otherWeb,"website",ids.first,"telegram")).status,404);
 assert.equal(calls.length,0);
 const photo=await f.play();
 assert.equal(photo.status,200);
 assert.equal(photo.headers.get("content-type"),"image/jpeg");
 assert.equal(photo.headers.get("location"),null);
 assert.deepEqual(new Uint8Array(await photo.arrayBuffer()),jpg);
 const video=await f.play(ids.first,"telegram",ids.video,"telegram",f.founder,{range:"bytes=4-7"});
 assert.equal(video.status,206);
 assert.equal(video.headers.get("content-range"),"bytes 4-7/12");
 assert.deepEqual(new Uint8Array(await video.arrayBuffer()),mp4.subarray(4,8));
 assert.ok(calls.every(c=>c.init.redirect==="error"));
 supportsRanges=true;const rangeBefore=calls.length;
 const efficient=await f.play(ids.first,"telegram",ids.video,"telegram",f.founder,{range:"bytes=4-7"});
 assert.equal(efficient.status,206);
 assert.deepEqual(new Uint8Array(await efficient.arrayBuffer()),mp4.subarray(4,8));
 assert.deepEqual(calls.slice(rangeBefore+1).map(c=>c.init.headers.range),["bytes=4-7","bytes=0-11"]);
 supportsRanges=false;
 unsafe=true;const old=calls.length;assert.equal((await f.play()).status,404);assert.equal(calls.length,old+1);
 unsafe=false;clear=true;const before=calls.length;assert.equal((await f.play()).status,404);assert.equal(calls.length,before+1,"cleared album isn't downloaded");
});

test("flags are founder-only audited, same-owner, idempotent, reversible and never change uploaded media or consent",async t=>{
 const f=await setup();t.after(()=>f.sql.close());
 assert.equal((await f.flag(ids.first,"telegram","policy_violation",f.ordinary)).status,401);
 assert.equal((await f.flag(ids.otherWeb,"website","policy_violation")).status,404);
 assert.equal((await f.flag(ids.first,"telegram","bad-reason")).status,400);
 assert.equal((await f.flag(ids.first,"telegram","policy_violation",f.founder,ids.first,"telegram",{origin:"https://outsider.example"})).status,403);
 assert.equal((await f.flag(ids.first,"telegram","policy_violation",f.founder,ids.first,"telegram",{"sec-fetch-site":"cross-site"})).status,403);
 assert.deepEqual(await (await f.flag()).json(),{flag:"policy_violation"});
 assert.deepEqual(await (await f.flag()).json(),{flag:"policy_violation"});
 assert.equal((await (await f.list()).json()).items[0].flag,"policy_violation");
 assert.deepEqual(await (await f.flag(ids.ownWeb,"website","wrong_person")).json(),{flag:"wrong_person"});
 assert.deepEqual(await (await f.flag(ids.first,"telegram","clear")).json(),{flag:null});
 const items=(await (await f.list()).json()).items;
 assert.equal(items[0].flag,null);
 assert.equal(items.find(i=>i.id===ids.ownWeb).flag,"wrong_person");
 const audit=f.sql.prepare("SELECT action,actor FROM admin_audit WHERE action LIKE 'media:flag:%' ORDER BY rowid").all();
 assert.deepEqual(audit.map(x=>x.action),["media:flag:policy_violation","media:flag:wrong_person","media:flag:clear"]);
 assert.ok(audit.every(x=>x.actor===founderMember));
 assert.equal(f.sql.prepare("SELECT share_nonce FROM telegram_profile_album_files WHERE id=?").get(ids.first).share_nonce,null);
 assert.equal(f.sql.prepare("SELECT moderation_status FROM profile_media WHERE id=?").get(ids.ownWeb).moderation_status,"pending");
 assert.equal(f.sql.prepare("SELECT COUNT(*) AS n FROM staged_media_moderation_audit").get().n,0);
});

test("directory search and private profile pictures remain founder-only, separate from discovery and removable",async t=>{
 const f=await setup();t.after(()=>f.sql.close());
 f.sql.exec(readFileSync(new URL("../database/staged/member-directory-portraits.sql",import.meta.url),"utf8"));
 f.sql.exec("UPDATE member_profiles SET age_years=28,city='Lagos',area='Ikeja',visibility='discovery' WHERE member_id='a'");
 const bytes=new Uint8Array(180);bytes.set([255,216,255]);bytes.set([255,217],178);
 f.sql.prepare("UPDATE member_directory_portraits SET jpeg=?,consent_ms=123 WHERE member_id='a'").run(bytes);
 const list=await (await f.get("memberPage=0&q=ikeja&ready=1")).json();
 assert.equal(list.total,1);
 const m=list.members[0];
 assert.equal(m.age,28);assert.equal(m.city,"Lagos");assert.equal(m.hasPortrait,true);
 const query="portrait="+m.portraitRef+"&kind=profile";
 assert.equal((await f.get(query,f.ordinary)).status,401);
 assert.equal((await f.get(query,f.founder,{"sec-fetch-site":"cross-site"})).status,403);
 assert.deepEqual(new Uint8Array(await (await f.get(query)).arrayBuffer()),bytes);
 f.sql.exec("UPDATE member_directory_portraits SET jpeg=NULL,consent_ms=NULL");
 assert.equal((await f.get(query)).status,404);
 f.sql.exec("UPDATE member_profiles SET visibility='hidden'");
 assert.equal((await (await f.get("memberPage=0&ready=1")).json()).total,0);
});
