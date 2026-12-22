import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {binding} from "./helpers/d1-sqlite.js";
import {decideMedia,privateReviewPlayback} from "../functions/_lib/media-moderation.js";
import {discoveryPhotoEnabled,ownDiscoveryPhoto,uploadDiscoveryPhoto,withDiscoveryPhotos,readDiscoveryPhoto,withdrawDiscoveryPhoto} from "../functions/_lib/discovery-photo.js";

const matches=[{id:"owner",name:"Example"}],receiptId="sample-search-receipt",memberId="owner";
const image=Uint8Array.from([82,73,70,70,14,0,0,0,87,69,66,80,86,80,56,32,2,0,0,0,1,2]); // Fake bytes only for the isolated service stubs.
const status=n=>err=>err.status===n;
function form(consent="show_in_discover",type="image/webp"){
 const body=new FormData();
 body.set("file",new File([image],"test",{type}));body.set("consent",consent);
 return new Request("https://example.test/api/discovery-photo",{method:"POST",body});
}
function fixture(t){
 const raw=new DatabaseSync(":memory:");
 t.after(()=>raw.close());
 const files=["schema.sql","0002_member_features.sql","0003_connection_workflow.sql",...["agent-credit-ledger","telegram-web-session","operations-roles","profile-media-moderation","web-credit-spending","website-paid-workflow","member-location","telegram-media-consent","member-blocking","member-media-scan","member-media-withdrawal"].map(x=>"staged/"+x+".sql")];
 for(const file of files)raw.exec(readFileSync(new URL("../database/"+file,import.meta.url),"utf8"));
 raw.exec(`INSERT INTO members(id,status,adult_assurance_status) VALUES ('viewer','active','passed'),('owner','active','passed'),('other','active','passed'),('reviewer','active','passed');
 INSERT INTO member_profiles(member_id,public_name,age_years,city,state_region,visibility,permits_invites) VALUES ('owner','Example',31,'Abeokuta','Ogun','discovery',1);
 INSERT INTO member_intents(member_id,intent_id) VALUES ('owner','fwb');
 INSERT INTO availability_sessions(id,member_id,intent_id,started_at,expires_at,state,reserve_credits) VALUES ('open','owner','fwb',datetime('now','-5 minutes'),'2099-01-01T00:00:00Z','reserved',0);
 INSERT INTO search_requests(id,member_id,intent_id,units,results_json) VALUES ('sample-search-receipt','viewer','fwb',0,'["owner"]');
 INSERT INTO staged_operations_roles(member_id,role,granted_by) VALUES ('reviewer','trust_safety','owner');`);
 const data=new Map();
 const env={DB:binding(raw),DISCOVERY_PHOTO_ENABLED:"true",MEMBER_MEDIA_ENABLED:"true",MEMBER_BLOCKING_GUARDS_REQUIRED:"true",
  OPERATIONS_ROLES_ENABLED:"true",MEDIA_MODERATION_ENABLED:"true",MEDIA_MODERATION_PLAYBACK_ENABLED:"true",
  DISCOVERY_IMAGE_SANITIZER:{fetch:async()=>new Response(image,{headers:{"content-type":"image/webp"}})},
  PROFILE_MEDIA_SCANNER:{fetch:async request=>{
   assert.deepEqual(new Uint8Array(await request.arrayBuffer()),image);
   assert.equal(request.headers.get("content-type"),"image/webp");
   return new Response(null,{status:204});
  }},
  PROFILE_MEDIA:{
   async put(key,bytes,metadata){
    const obj={etag:"cleaned",size:bytes.byteLength,...metadata,bytes};
    data.set(key,obj);
    return obj;
   },
   async head(key){return data.get(key);},
   async get(key,{onlyIf}){
    const obj=data.get(key);
    if(obj?.etag===onlyIf.etagMatches)return {...obj,body:new Response(obj.bytes).body};
   },
   async delete(key){data.delete(key);}
  }
 };
 return {raw,env,data};
}

test("a single consented Discover photo requires the private sanitizer, scan, human review and current viewer receipt",async t=>{
 const {raw,env,data}=fixture(t);
 assert.equal(discoveryPhotoEnabled({...env,DISCOVERY_IMAGE_SANITIZER:undefined}),false);
 assert.equal(discoveryPhotoEnabled({...env,PROFILE_MEDIA_SCANNER:undefined}),false);
 const malformed=Uint8Array.from(image);malformed.set([69,88,73,70],12);
 await assert.rejects(uploadDiscoveryPhoto(form(),{...env,DISCOVERY_IMAGE_SANITIZER:{fetch:async()=>new Response(malformed,{headers:{"content-type":"image/webp"}})}},memberId),status(503));
 await assert.rejects(uploadDiscoveryPhoto(form(""),env,memberId),status(400));
 await assert.rejects(uploadDiscoveryPhoto(form("show_in_discover","video/mp4"),env,memberId),status(400));
 assert.deepEqual(await uploadDiscoveryPhoto(form(),env,memberId),{photo:{status:"pending"}});
 await assert.rejects(uploadDiscoveryPhoto(form(),env,memberId),status(409));
 const id=raw.prepare("SELECT media_id FROM staged_website_preview_choice").get().media_id;
 const args={receiptId,memberId,id};
 assert.deepEqual(await withDiscoveryPhotos(env,matches,receiptId),matches);
 await assert.rejects(readDiscoveryPhoto(env,"viewer",args),status(404));
 const reviewed=await privateReviewPlayback(new Request("https://example.test"),env,"reviewer",id);
 assert.equal(reviewed.status,200);
 await assert.rejects(decideMedia(env,"reviewer",{id,decision:"approve",reviewed:true}),status(400));
 await decideMedia(env,"reviewer",{id,decision:"approve",reviewed:true,discover:true});
 assert.deepEqual(await ownDiscoveryPhoto(env,memberId),{photo:{status:"approved"}});
 const listed=await withDiscoveryPhotos(env,matches,receiptId);
 assert.equal(new URL(listed[0].photoUrl,"https://example.test").searchParams.get("photo"),id);
 assert.equal(listed[0].photoUrl.includes("/discover/"),false);
 await assert.rejects(readDiscoveryPhoto(env,"other",args),status(404));
 const accepted=await readDiscoveryPhoto(env,"viewer",args);
 assert.equal(accepted.headers.get("cache-control"),"private, no-store, max-age=0");
 assert.deepEqual(new Uint8Array(await accepted.arrayBuffer()),image);
 const key="owner/discover/"+id;
 const approvedObject=data.get(key);
 data.set(key,{...approvedObject,etag:"replaced"});
 await assert.rejects(readDiscoveryPhoto(env,"viewer",args),status(404));
 data.set(key,approvedObject);
 raw.exec("UPDATE member_profiles SET permits_invites=0");
 await assert.rejects(readDiscoveryPhoto(env,"viewer",args),status(404));
 raw.exec("UPDATE member_profiles SET permits_invites=1");
 raw.exec("UPDATE search_requests SET created_at=datetime('now','-31 minutes')");
 await assert.rejects(readDiscoveryPhoto(env,"viewer",args),status(404));
 raw.exec("UPDATE search_requests SET created_at=datetime('now')");
 assert.deepEqual(await withdrawDiscoveryPhoto(env,memberId),{photo:null});
 assert.equal(data.size,0);
 await assert.rejects(readDiscoveryPhoto(env,"viewer",args),status(404));
});

test("a legacy Discover choice or approved private introduction photo is never reused",async t=>{
 const {raw,env}=fixture(t);
 const id=crypto.randomUUID(),key="owner/"+id;
 raw.prepare("INSERT INTO profile_media(id,member_id,media_type,audience,moderation_status,storage_key,mime_type,size_bytes) VALUES (?,'owner','photo','hidden','approved',?,'image/webp',20)").run(id,key);
 raw.prepare("INSERT INTO staged_member_media_scans(media_id,storage_etag) VALUES (?,'private')").run(id);
 raw.prepare("INSERT INTO staged_media_moderation_audit(media_id,reviewer_id,status,reason,reviewed_etag) VALUES (?,'reviewer','approved','policy_passed','private')").run(id);
 raw.prepare("INSERT INTO staged_website_preview_choice(member_id,media_id) VALUES ('owner',?)").run(id);
 assert.deepEqual(await withDiscoveryPhotos(env,matches,receiptId),matches);
 await assert.rejects(readDiscoveryPhoto(env,"viewer",{receiptId,memberId,id}),status(404));
 assert.deepEqual(await ownDiscoveryPhoto(env,memberId),{photo:null});
 assert.deepEqual(await withdrawDiscoveryPhoto(env,memberId),{photo:null});
 assert.equal(raw.prepare("SELECT moderation_status FROM profile_media WHERE id=?").get(id).moderation_status,"approved");
});
