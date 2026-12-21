import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {eligibleMediaSql,extractTelegramProfileMedia,buildProtectedTelegramSend} from "../functions/_lib/telegram-profile-media.js";

test("Telegram uploads start hidden and pending, and are limited to the sender's private bot chat",()=>{
 const u={chat:{type:"private",id:101},from:{id:101},photo:[{file_id:"file-example",file_unique_id:"unique-example",file_size:100}]};
 assert.deepEqual(extractTelegramProfileMedia(u),{type:"photo",fileId:"file-example",uniqueId:"unique-example",ownerTelegramId:"101",moderationStatus:"pending",audience:"hidden"});
 assert.equal(extractTelegramProfileMedia({...u,chat:{type:"group",id:101}}),null);
 assert.equal(extractTelegramProfileMedia({...u,from:{id:99}}),null);
 assert.equal(extractTelegramProfileMedia({...u,video:{file_id:"x",file_unique_id:"y",file_size:10,duration:31}}),null);
});

test("media access denies outsiders, hidden or unapproved files, unverified members and revoked grants",()=>{
 const db=new DatabaseSync(":memory:");
 try{
  for(const f of ["schema.sql","staged/telegram-media-consent.sql"])db.exec(readFileSync(new URL("../database/"+f,import.meta.url),"utf8"));
  db.exec("INSERT INTO members(id,telegram_user_id,status,adult_assurance_status) VALUES('a','101','active','passed'),('b','102','active','passed'),('c','103','active','passed'); INSERT INTO member_profiles(member_id,visibility,permits_invites) VALUES('a','discovery',1),('b','discovery',1),('c','discovery',1)");
  db.exec("INSERT INTO introduction_requests(id,requester_id,recipient_id,intent_id,state,requester_approved_at,expires_at) VALUES('req','a','b','fwb','requested',datetime('now'),datetime('now','+1 hour')); INSERT INTO profile_media(id,member_id,telegram_file_id,media_type,audience,moderation_status) VALUES('pic','a','fixture','photo','approved-only','pending'); INSERT INTO staged_telegram_media_grants(connection_id,media_id,recipient_id,scope) VALUES('req','pic','b','preview'),('req','pic','b','mutual'),('req','pic','c','preview')");
  db.exec("CREATE TABLE staged_website_connections(id TEXT);CREATE TABLE staged_web_connection_spends(id TEXT,connection_id TEXT,payer_id TEXT,units INTEGER);CREATE TABLE staged_web_credit_reversals(spend_id TEXT)");
  const q=db.prepare(eligibleMediaSql());
  assert.equal(q.get("req","pic","preview","102"),undefined);
  db.exec("UPDATE profile_media SET moderation_status='approved' WHERE id='pic'");
  assert.equal(q.get("req","pic","preview","103"),undefined);
  assert.equal(q.get("req","pic","mutual","102"),undefined);
  assert.equal(q.get("req","pic","preview","102"),undefined);
  db.exec("UPDATE introduction_requests SET state='both_accepted',recipient_approved_at=datetime('now')");
  assert.equal(q.get("req","pic","mutual","102"),undefined);
  db.exec("UPDATE introduction_requests SET state='completed'");
  assert.equal(q.get("req","pic","mutual","102"),undefined);
  db.exec("INSERT INTO staged_website_connections VALUES('req'); INSERT INTO staged_web_connection_spends VALUES('charge','req','a',5000)");
  assert.deepEqual(buildProtectedTelegramSend(q.get("req","pic","preview","102"),"102"),{method:"sendPhoto",payload:{chat_id:"102",photo:"fixture",protect_content:true}});
  assert.ok(q.get("req","pic","mutual","102"));
  db.exec("UPDATE members SET adult_assurance_status='failed' WHERE id='b'");
  assert.equal(q.get("req","pic","mutual","102"),undefined);
  db.exec("UPDATE members SET adult_assurance_status='passed' WHERE id='b'; UPDATE staged_telegram_media_grants SET revoked_at=datetime('now') WHERE scope='mutual'");
  assert.equal(q.get("req","pic","mutual","102"),undefined);
  db.exec("UPDATE profile_media SET audience='hidden' WHERE id='pic'");
  assert.equal(q.get("req","pic","preview","102"),undefined);
 }finally{db.close();}
});
