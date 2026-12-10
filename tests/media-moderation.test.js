import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {test} from "node:test";
import {onRequestGet,onRequestPost} from "../functions/api/media-moderation.js";
import {issueHandoff,redeemHandoff,webCookie} from "../functions/_lib/telegram-web-session.js";
import {binding} from "./helpers/d1-sqlite.js";

const origin="https://emorva.example";
const schemas=["schema.sql","0002_member_features.sql","0003_connection_workflow.sql","staged/agent-credit-ledger.sql","staged/telegram-web-session.sql","staged/operations-roles.sql","staged/profile-media-moderation.sql"];
async function setup(){
 const db=new DatabaseSync(":memory:");
 for(const file of schemas)db.exec(readFileSync(new URL("../database/"+file,import.meta.url),"utf-8"));
 db.exec(`INSERT INTO members(id,telegram_user_id,status,adult_assurance_status)
  VALUES('founder','100','active','unverified'),('reviewer','110','active','unverified'),('adult','200','active','passed'),('finance','210','active','unverified'),('pending','300','pending','unverified');
 INSERT INTO staged_founder_roles(member_id) VALUES('founder');
 INSERT INTO staged_operations_roles(member_id,role,granted_by) VALUES('reviewer','trust_safety','founder'),('finance','finance','founder');
 INSERT INTO profile_media(id,member_id,telegram_file_id,telegram_unique_id,media_type,audience,storage_key,mime_type,size_bytes) VALUES
  ('good','adult','raw-telegram-a','unique-secret','photo','discovery','adult/good','image/png',10),
  ('metadata-only','adult','raw-telegram-b','not-a-public-id','photo','hidden',NULL,NULL,NULL),
  ('pending-age','pending','raw-telegram-c','not-public','photo','hidden','pending/pending-age','image/png',10),
  ('self-review','reviewer',NULL,NULL,'photo','hidden','reviewer/self-review','image/png',10),
  ('external-object','adult',NULL,NULL,'photo','hidden','unrelated/private-key','image/png',10);`);
 const file={size:10,etag:"fixture-etag-1",httpMetadata:{contentType:"image/png"}};
 const stored=new Map([["adult/good",file],["pending/pending-age",file]]);
 const fetches=[];
 const env={
  DB:binding(db),TELEGRAM_BOT_TOKEN:"test-only-token",TELEGRAM_WEB_SIGNIN_ENABLED:"true",
  FOUNDER_TELEGRAM_SIGNIN_ENABLED:"true",FOUNDER_TELEGRAM_USER_ID:"100",
  MEDIA_MODERATION_ENABLED:"true",MEDIA_MODERATION_PLAYBACK_ENABLED:"true",OPERATIONS_ROLES_ENABLED:"true",
  PROFILE_MEDIA:{
   async head(key){return stored.get(key)||null;},
   async get(key,{onlyIf,range}){
    fetches.push({key,onlyIf,range});
    const record=stored.get(key);
    if(!record||onlyIf.etagMatches!==record.etag)return null;
    return {...record,body:new Uint8Array(range?.length??record.size)};
   }
  }
 };
 const webAuth=async id=>{
  const {code,pin}=await issueHandoff(env,id);return webCookie(await redeemHandoff(env,code,pin)).split(";")[0];
 };
 const founder=await webAuth("100"),ordinary=await webAuth("200"),reviewer=await webAuth("110"),finance=await webAuth("210");
 const get=(suffix="",cookie=reviewer,headers={})=>onRequestGet({env,request:new Request(origin+"/api/media-moderation"+suffix,{headers:{cookie,...headers}})});
 const post=(body,cookie=reviewer,headers={})=>onRequestPost({env,request:new Request(origin+"/api/media-moderation",{method:"POST",headers:{cookie,origin,"content-type":"application/json",...headers},body:JSON.stringify(body)})});
 return {db,env,founder,ordinary,reviewer,finance,webAuth,get,post,fetches,file};
}

test("moderation queue is flag and delegated role only, and does not expose provider or member fields",async t=>{
 const {db,env,founder,reviewer,ordinary,finance,get,post,fetches}=await setup();
 t.after(()=>db.close());
 assert.equal((await get("","")).status,401);
 assert.equal((await get("",ordinary)).status,403);
 assert.equal((await get("?preview=good",ordinary)).status,403);
 assert.equal((await post({id:"good",decision:"reject",reason:"unavailable"},ordinary)).status,403);
 assert.equal((await get("",founder)).status,403);
 assert.equal((await get("",finance)).status,403);
 assert.equal((await get("",reviewer,{"sec-fetch-site":"same-site"})).status,403);
 assert.equal((await post({id:"good",decision:"reject",reason:"unavailable"},reviewer,{origin:"https://outsider.example"})).status,403);
 assert.equal(fetches.length,0);
 const response=await get();
 assert.match(response.headers.get("cache-control"),/no-store/);
 const result=await response.json();
 assert.deepEqual(result.items.map(i=>i.id).sort(),["external-object","good","metadata-only","pending-age"]);
 assert.deepEqual(result.items.filter(i=>i.readyForReview).map(i=>i.id),["good"]);
 assert.doesNotMatch(JSON.stringify(result),/raw-telegram|unique-secret|adult\/good|reviewer\/self-review|unrelated\/private-key|private\.example/);
 env.OPERATIONS_ROLES_ENABLED="false";
 assert.equal((await get()).status,404);
 env.OPERATIONS_ROLES_ENABLED="true";
 env.MEDIA_MODERATION_ENABLED="false";
 assert.equal((await get()).status,404);
});

test("approval needs a private play-open receipt, verified adult, unchanged asset and an explicit reviewed decision",async t=>{
 const {db,env,reviewer,get,post,fetches,file}=await setup();
 t.after(()=>db.close());
 const approve=id=>post({id,decision:"approve",reviewed:true});
 assert.equal((await post({id:"good",decision:"approve"})).status,400);
 assert.equal((await approve("good")).status,409);
 assert.equal((await get("?preview=metadata-only")).status,404);
 assert.equal((await get("?preview=pending-age")).status,404);
 assert.equal((await get("?preview=self-review")).status,404);
 assert.equal((await get("?preview=external-object")).status,404);
 assert.equal((await approve("metadata-only")).status,404);
 assert.equal((await approve("pending-age")).status,404);
 assert.equal((await get("?preview=good",reviewer,{range:"bytes=0-1,3-4"})).status,416);
 assert.equal(fetches.length,0);
 env.MEDIA_MODERATION_PLAYBACK_ENABLED="false";
 assert.equal((await get("?preview=good")).status,503);
 assert.equal((await approve("good")).status,503);
 env.MEDIA_MODERATION_PLAYBACK_ENABLED="true";
 const part=await get("?preview=good",reviewer,{range:"bytes=2-5"});
 assert.equal(part.status,206);
 assert.equal(part.headers.get("content-range"),"bytes 2-5/10");
 assert.equal(part.headers.get("cross-origin-resource-policy"),"same-origin");
 assert.match(part.headers.get("cache-control"),/private, no-store/);
 assert.equal((await part.arrayBuffer()).byteLength,4);
 file.etag="fixture-etag-2";
 assert.equal((await approve("good")).status,409);
 const preview=await get("?preview=good");
 assert.equal(preview.status,200);
 assert.equal((await preview.arrayBuffer()).byteLength,10);
 const approved=await approve("good");
 assert.deepEqual(await approved.json(),{status:"approved",published:false});
 const row=db.prepare("SELECT moderation_status status,audience FROM profile_media WHERE id='good'").get();
 assert.deepEqual({...row},{status:"approved",audience:"hidden"});
 const audit=db.prepare("SELECT reviewer_id,status,reason,reviewed_etag FROM staged_media_moderation_audit WHERE media_id='good'").get();
 assert.deepEqual({...audit},{reviewer_id:"reviewer",status:"approved",reason:"policy_passed",reviewed_etag:"fixture-etag-2"});
 assert.throws(()=>db.exec("UPDATE staged_media_moderation_audit SET reason='unavailable'"),/append-only/);
 assert.throws(()=>db.exec("DELETE FROM staged_media_moderation_audit"),/append-only/);
 assert.equal((await get("?preview=good")).status,404);
 assert.equal((await approve("good")).status,404);
 assert.equal((await post({id:"good",decision:"reject",reason:"policy_violation"})).status,409);
 assert.equal(db.prepare("SELECT count(*) AS n FROM staged_media_moderation_audit").get().n,1);
});

test("a delegated reviewer can reject metadata, but revocation takes effect during a pending approval",async t=>{
 const {db,env,get,post}=await setup();
 t.after(()=>db.close());
 const response=await post({id:"metadata-only",decision:"reject",reason:"unavailable"});
 assert.equal(response.status,200);
 assert.deepEqual(await response.json(),{status:"rejected",published:false});
 assert.equal(db.prepare("SELECT audience FROM profile_media WHERE id='metadata-only'").get().audience,"hidden");
 assert.equal((await get("?preview=good")).status,200);

 const head=env.PROFILE_MEDIA.head.bind(env.PROFILE_MEDIA);
 env.PROFILE_MEDIA.head=async key=>{
  const value=await head(key);
  db.exec("UPDATE staged_operations_roles SET revoked_at=granted_at, revoked_by='founder' WHERE member_id='reviewer' AND role='trust_safety'");
  return value;
 };
 const approval=await post({id:"good",decision:"approve",reviewed:true});
 assert.equal(approval.status,409);
 assert.equal(db.prepare("SELECT moderation_status FROM profile_media WHERE id='good'").get().moderation_status,"pending");
 assert.equal((await get()).status,403);
 assert.equal((await get("?preview=good")).status,403);
 assert.equal((await post({id:"pending-age",decision:"reject",reason:"identity_not_eligible"})).status,403);
 assert.equal(db.prepare("SELECT count(*) AS n FROM staged_media_moderation_audit").get().n,1);
});

test("revoking trust access during a private fetch does not return media or a playback receipt",async t=>{
 const {db,env,get}=await setup();
 t.after(()=>db.close());
 const fetchObject=env.PROFILE_MEDIA.get.bind(env.PROFILE_MEDIA);
 env.PROFILE_MEDIA.get=async (...args)=>{
  const asset=await fetchObject(...args);
  db.exec("UPDATE staged_operations_roles SET revoked_at=granted_at, revoked_by='founder' WHERE member_id='reviewer' AND role='trust_safety'");
  return asset;
 };
 const response=await get("?preview=good");
 assert.equal(response.status,409);
 assert.doesNotMatch(response.headers.get("content-type")||"",/^image\//);
 assert.equal(db.prepare("SELECT count(*) AS n FROM staged_media_review_proofs").get().n,0);
 assert.equal((await get("?preview=good")).status,403);
});
