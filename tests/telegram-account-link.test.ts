import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {hashTelegramLinkToken,makeTelegramLinkToken,telegramLinkSql} from "../functions/_lib/telegram-account-link.js";
test("Telegram linking is one-time and needs confirmation by the same website account",async()=>{
 const d=new DatabaseSync(":memory:");
 try{
  for(const f of ["schema.sql","staged/telegram-account-link.sql"])d.exec(readFileSync(new URL("../database/"+f,import.meta.url),"utf8"));
  d.exec("INSERT INTO members(id,telegram_user_id) VALUES ('owner',NULL),('other',NULL),('existing','42')");
  const raw=makeTelegramLinkToken();
  assert.match(raw,/^link_[A-Za-z0-9_-]{43}$/);
  const hashed=(await hashTelegramLinkToken(raw))!;
  assert.equal(hashed.length,64);
  assert.notEqual(hashed,raw);
  assert.equal(await hashTelegramLinkToken("invalid"),null);
  const issue=d.prepare(telegramLinkSql.issue),claim=d.prepare(telegramLinkSql.claim),confirm=d.prepare(telegramLinkSql.confirm);
  const issueOther=async(id:string)=>{const h=(await hashTelegramLinkToken(makeTelegramLinkToken()))!;issue.run(id,h,"other");return h};
  issue.run("first",hashed,"owner");
  assert.equal(confirm.run("first","owner","123").changes,0);
  assert.equal(claim.run("123",hashed).changes,1);
  assert.equal(claim.run("456",hashed).changes,0);
  assert.equal(confirm.run("first","other","123").changes,0);
  assert.equal(confirm.run("first","owner","456").changes,0);
  assert.equal(confirm.run("first","owner","123").changes,1);
  assert.equal(confirm.run("first","owner","123").changes,0);
  assert.equal(d.prepare("SELECT telegram_user_id FROM members WHERE id='owner'").get().telegram_user_id,"123");
  claim.run("42",await issueOther("duplicate"));
  assert.throws(()=>confirm.run("duplicate","other","42"),/cannot be linked automatically/);
  const exp=await issueOther("expired");
  d.exec("UPDATE staged_telegram_account_links SET expires_at=1 WHERE id='expired'");
  assert.equal(claim.run("999",exp).changes,0);
 }finally{d.close();}
});
