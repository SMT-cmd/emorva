import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {test} from "node:test";
import {onRequestGet,onRequestPost} from "../functions/api/media-moderation.js";
import {getTelegramFounder,getWebMember,issueHandoff,redeemHandoff,webCookie} from "../functions/_lib/telegram-web-session.js";
import {binding} from "./helpers/d1-sqlite.js";

const origin="https://emorva.example";
const schemas=["schema.sql","0002_member_features.sql","0003_connection_workflow.sql","staged/agent-credit-ledger.sql","staged/telegram-web-session.sql","staged/telegram-founder-pairing.sql","staged/profile-media-moderation.sql"];
async function setup(){
 const db=new DatabaseSync(":memory:");
 for(const file of schemas)db.exec(readFileSync(new URL("../database/"+file,import.meta.url),"utf-8"));
 db.exec(`INSERT INTO members(id,telegram_user_id,status,adult_assurance_status)
  VALUES('founder','100','active','unverified'),('adult','200','active','passed'),('pending','300','pending','unverified');
 INSERT INTO staged_founder_roles(member_id) VALUES('founder');
 INSERT INTO profile_media(id,member_id,telegram_file_id,telegram_unique_id,media_type,audience,storage_key,mime_type,size_bytes) VALUES
  ('good','adult','raw-telegram-a','unique-secret','photo','discovery','adult/good','image/png',10),
  ('metadata-only','adult','raw-telegram-b','not-a-public-id','photo','hidden',NULL,NULL,NULL),
  ('pending-age','pending','raw-telegram-c','not-public','photo','hidden','pending/pending-age','image/png',10),
  ('self-review','founder',NULL,NULL,'photo','hidden','founder/self-review','image/png',10),
  ('external-object','adult',NULL,NULL,'photo','hidden','unrelated/private-key','image/png',10);`);
 const file={size:10,etag:"fixture-etag-1",httpMetadata:{contentType:"image/png"}};
 const stored=new Map([["adult/good",file],["pending/pending-age",file]]);
 const fetches=[];
 const env={
  DB:binding(db),TELEGRAM_BOT_TOKEN:"test-only-token",TELEGRAM_WEB_SIGNIN_ENABLED:"true",
  FOUNDER_TELEGRAM_SIGNIN_ENABLED:"true",FOUNDER_TELEGRAM_USER_ID:"100",
  MEDIA_MODERATION_ENABLED:"true",MEDIA_MODERATION_PLAYBACK_ENABLED:"true",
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
 const founder=await webAuth("100"),ordinary=await webAuth("200");
 const get=(suffix="",cookie=founder,headers={})=>onRequestGet({env,request:new Request(origin+"/api/media-moderation"+suffix,{headers:{cookie,...headers}})});
 const post=(body,cookie=founder,headers={})=>onRequestPost({env,request:new Request(origin+"/api/media-moderation",{method:"POST",headers:{cookie,origin,"content-type":"application/json",...headers},body:JSON.stringify(body)})});
 return {db,env,founder,ordinary,webAuth,get,post,fetches,file};
}

test("moderation queue is flag- and founder-only, and does not expose provider or member fields",async t=>{
 const {db,env,founder,ordinary,get,post,fetches}=await setup();
 t.after(()=>db.close());
 assert.equal((await get("",ordinary)).status,401);
 assert.equal((await get("?preview=good",ordinary)).status,401);
 assert.equal((await post({id:"good",decision:"reject",reason:"unavailable"},ordinary)).status,401);
 assert.equal((await get("",founder,{"sec-fetch-site":"same-site"})).status,403);
 assert.equal((await post({id:"good",decision:"reject",reason:"unavailable"},founder,{origin:"https://outsider.example"})).status,403);
 assert.equal(fetches.length,0);
 const response=await get();
 assert.match(response.headers.get("cache-control"),/no-store/);
 const result=await response.json();
 assert.deepEqual(result.items.map(i=>i.id).sort(),["external-object","good","metadata-only","pending-age"]);
 assert.deepEqual(result.items.filter(i=>i.readyForReview).map(i=>i.id),["good"]);
 assert.doesNotMatch(JSON.stringify(result),/raw-telegram|unique-secret|adult\/good|founder\/self-review|unrelated\/private-key|private\.example/);
 env.MEDIA_MODERATION_ENABLED="false";
 assert.equal((await get()).status,404);
});

test("approval needs a private play-open receipt, verified adult, unchanged asset and an explicit reviewed decision",async t=>{
 const {db,env,founder,get,post,fetches,file}=await setup();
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
 assert.equal((await get("?preview=good",founder,{range:"bytes=0-1,3-4"})).status,416);
 assert.equal(fetches.length,0);
 env.MEDIA_MODERATION_PLAYBACK_ENABLED="false";
 assert.equal((await get("?preview=good")).status,503);
 assert.equal((await approve("good")).status,503);
 env.MEDIA_MODERATION_PLAYBACK_ENABLED="true";
 const part=await get("?preview=good",founder,{range:"bytes=2-5"});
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
 assert.deepEqual({...audit},{reviewer_id:"founder",status:"approved",reason:"policy_passed",reviewed_etag:"fixture-etag-2"});
 assert.throws(()=>db.exec("UPDATE staged_media_moderation_audit SET reason='unavailable'"),/append-only/);
 assert.throws(()=>db.exec("DELETE FROM staged_media_moderation_audit"),/append-only/);
 assert.equal((await get("?preview=good")).status,404);
 assert.equal((await approve("good")).status,404);
 assert.equal((await post({id:"good",decision:"reject",reason:"policy_violation"})).status,409);
 assert.equal(db.prepare("SELECT count(*) AS n FROM staged_media_moderation_audit").get().n,1);
});

test("a paired founder can document rejection of metadata without seeing content; revocation takes effect",async t=>{
 const {db,env,founder,webAuth,get,post}=await setup();
 t.after(()=>db.close());
 env.FOUNDER_TELEGRAM_PAIRING_REQUIRED="true";
 db.prepare("INSERT INTO staged_telegram_founder_pairings(token_hash,telegram_user_id,operator_reference,expires_at) VALUES(?,'100','fixture-operator',unixepoch()+600)").run("1".repeat(64));
 db.exec("UPDATE members SET status='pending' WHERE id='founder'; UPDATE staged_telegram_founder_pairings SET redeemed_member_id='founder',redeemed_at=unixepoch()");
 assert.equal((await get("",founder)).status,401);
 const paired=await webAuth("100");
 const req=new Request(origin+"/api/media-moderation",{headers:{cookie:paired}});
 assert.equal((await getWebMember(req,env))?.id,"founder");
 assert.equal((await getTelegramFounder(req,env))?.memberId,"founder");
 assert.equal((await get("",paired)).status,200);
 const response=await post({id:"metadata-only",decision:"reject",reason:"unavailable"},paired);
 assert.equal(response.status,200);
 assert.deepEqual(await response.json(),{status:"rejected",published:false});
 assert.equal(db.prepare("SELECT audience FROM profile_media WHERE id='metadata-only'").get().audience,"hidden");
 db.exec("UPDATE staged_telegram_founder_pairings SET revoked_at=unixepoch()");
 assert.equal((await get("",paired)).status,401);
 assert.equal((await post({id:"pending-age",decision:"reject",reason:"identity_not_eligible"},paired)).status,401);
});
