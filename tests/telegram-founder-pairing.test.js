import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash,createHmac} from "node:crypto";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {binding} from "./helpers/d1-sqlite.js";
import {onRequestGet, onRequestPost} from "../functions/api/telegram-founder-pairing.js";
import {onRequestPost as web} from "../functions/api/telegram-web-signin.js";
import {onRequestGet as founderWorkspace} from "../functions/api/founder-workspace.js";

const origin="https://emorva.example";
const bot="fixture-only";
const founderId=43210;
const clock=()=>Math.floor(Date.now()/1000);
const fixtureCode=char=>"emorva_"+char.repeat(64);
const digest=value=>createHash("sha256").update(value).digest("hex");
function signed(id,date=clock(),key=bot){
 const query=new URLSearchParams({auth_date:String(date),user:JSON.stringify({id,first_name:"Fixture"})});
 const fields=[...query].map(([k,v])=>k+"="+v).sort().join("\n");
 query.set("hash",createHmac("sha256",createHmac("sha256","WebAppData").update(key).digest()).update(fields).digest("hex"));
 return "tma "+query.toString();
}
function boot(){
 const sql=new DatabaseSync(":memory:");
 const files=["schema.sql","0002_member_features.sql","staged/agent-credit-ledger.sql","staged/agent-applications.sql","staged/telegram-web-session.sql","staged/telegram-founder-pairing.sql","staged/website-topups.sql"];
 for(const path of files)sql.exec(readFileSync(new URL("../database/"+path,import.meta.url),"utf8"));
 const db=binding(sql),prepare=db.prepare;
 db.prepare=query=>{const statement=prepare(query);return {...statement,all:()=>statement.bind().all()};};
 const env={DB:db,TELEGRAM_BOT_TOKEN:bot,TELEGRAM_WEB_SIGNIN_ENABLED:"true",FOUNDER_TELEGRAM_SIGNIN_ENABLED:"true",
  FOUNDER_TELEGRAM_PAIRING_REQUIRED:"true",FOUNDER_TELEGRAM_PAIRING_ENABLED:"true",FOUNDER_TELEGRAM_USER_ID:String(founderId)};
 const url=origin+"/api/telegram-founder-pairing";
 const write=(handler,body,authorization,headers={})=>handler({env,request:new Request(url,{method:"POST",headers:{
  origin,"content-type":"application/json",...(authorization?{authorization}:{}),...headers
 },body:JSON.stringify(body)})});
 const claim=(code,signature=signed(founderId),options={})=>write(onRequestPost,{code,...options.body},signature,options.headers);
 const issue=async id=>(await write(web,{action:"issue"},signed(id))).json();
 const session=async proof=>{
  const response=await write(web,{action:"redeem",...proof});
  const cookie=response.headers.get("set-cookie")?.split(";")[0];
  return {status:response.status,cookie,body:await response.json()};
 };
 const workspace=cookie=>founderWorkspace({env,request:new Request(origin+"/api/founder-workspace",{headers:cookie?{cookie}:{}})});
 const provision=(code,issued=clock(),expires=issued+60,id=founderId)=>{
  sql.prepare("INSERT INTO staged_telegram_founder_pairings(token_hash,telegram_user_id,operator_reference,issued_at,expires_at) VALUES(?,?,?,?,?)")
   .run(digest(code),String(id),"fixture-approval",issued,expires);
 };
 const revoke=code=>sql.prepare("UPDATE staged_telegram_founder_pairings SET revoked_at=unixepoch() WHERE token_hash=?").run(digest(code));
 const count=table=>sql.prepare("SELECT count(*) n FROM "+table).get().n;
 return {sql,env,claim,issue,session,workspace,provision,revoke,count};
}
test("founder grant is disabled by default and requires fresh, same-origin, signed Telegram proof for the exact configured account",async()=>{
 const {sql,env,claim,provision,count}=boot(),code=fixtureCode("a");
 provision(code);
 delete env.FOUNDER_TELEGRAM_PAIRING_ENABLED;
 assert.deepEqual(await onRequestGet({env}).json(),{enabled:false});
 assert.equal((await claim(code)).status,404);
 env.FOUNDER_TELEGRAM_PAIRING_ENABLED="true";
 assert.deepEqual(await onRequestGet({env}).json(),{enabled:true});
 assert.equal((await claim(code,signed(founderId),{headers:{origin:"https://fixture-outside.example"}})).status,403);
 assert.equal((await claim(code,signed(founderId,clock()-301))).status,401);
 assert.equal((await claim(code,signed(founderId,clock(),"wrong key"))).status,401);
 assert.equal((await claim(code,signed(1),{body:{telegram_user_id:founderId,member_id:"fake-founder"}})).status,403);
 assert.equal((await claim(fixtureCode("b"))).status,403);
 assert.equal(count("members"),0);
 assert.equal(count("staged_founder_roles"),0);
 assert.equal(sql.prepare("SELECT redeemed_at FROM staged_telegram_founder_pairings").get().redeemed_at,null);
});

test("one successful audit grants founder without activating the member, and no replay or second claimant is accepted",async()=>{
 const {sql,env,claim,issue,session,workspace,provision,count}=boot(),code=fixtureCode("c");
 provision(code);
 provision(fixtureCode("d"));
 env.TELEGRAM_FOUNDER_PILOT_ONLY="true";
 const results=await Promise.all([claim(code),claim(code),claim(fixtureCode("d"))]);
 assert.equal(results.filter(r=>r.status===200).length,1);
 assert.equal(results.filter(r=>r.status===403).length,2);
 assert.equal(count("members"),1);
 assert.equal(count("staged_founder_roles"),1);
 const m=sql.prepare("SELECT id,status,adult_assurance_status FROM members").get();
 assert.equal(m.status,"pending");
 assert.equal(m.adult_assurance_status,"unverified");
 const audit=sql.prepare("SELECT redeemed_member_id,redeemed_at,operator_reference FROM staged_telegram_founder_pairings WHERE redeemed_at IS NOT NULL").get();
 assert.equal(audit.redeemed_member_id,m.id);
 assert.equal(audit.operator_reference,"fixture-approval");
 assert.notEqual(audit.redeemed_at,null);
 delete env.FOUNDER_TELEGRAM_PAIRING_ENABLED;
 const valid=await session(await issue(founderId));
 assert.equal(valid.status,200);
 assert.equal(valid.body.workspace,"founder");
 assert.equal((await workspace(valid.cookie)).status,200);
 sql.prepare("UPDATE members SET status='suspended' WHERE id=?").run(m.id);
 assert.equal((await workspace(valid.cookie)).status,401);
});

test("expiry, prior revocation, and suspended members do not consume challenges or create roles",async()=>{
 const {sql,claim,provision,revoke,count}=boot();
 const expired=fixtureCode("e"),revoked=fixtureCode("f"),suspended=fixtureCode("1");
 provision(expired,clock()-120,clock()-60);
 provision(revoked);
 revoke(revoked);
 assert.equal((await claim(expired)).status,403);
 assert.equal((await claim(revoked)).status,403);
 assert.equal(count("members"),0);
 sql.prepare("INSERT INTO members(id,telegram_user_id,status) VALUES('existing',?,'suspended')").run(String(founderId));
 provision(suspended);
 assert.equal((await claim(suspended)).status,403);
 assert.equal(count("staged_founder_roles"),0);
 assert.equal(sql.prepare("SELECT count(*) n FROM staged_telegram_founder_pairings WHERE redeemed_at IS NOT NULL").get().n,0);
 assert.throws(()=>sql.exec("UPDATE staged_telegram_founder_pairings SET revoked_at=NULL WHERE revoked_at IS NOT NULL"),/immutable/);
});

test("grant and revocation rotate web sessions; a preissued unused code cannot restore revoked access",async()=>{
 const {sql,claim,issue,session,workspace,provision,revoke,count}=boot(),code=fixtureCode("2");
 const oldHandoff=await issue(founderId);
 const old=await session(await issue(founderId));
 assert.equal(old.status,200);
 assert.equal(old.body.workspace,"member");
 assert.equal((await workspace(old.cookie)).status,401);
 sql.exec("INSERT INTO members(id,telegram_user_id) VALUES ('existing-ordinary','21')");
 const outsider=await session(await issue(21));
 assert.equal(outsider.status,200);
 assert.equal((await workspace(outsider.cookie)).status,401);
 provision(code);
 provision(fixtureCode("3"));
 assert.equal((await claim(code)).status,200);
 assert.equal((await session(oldHandoff)).status,401);
 assert.equal((await workspace(old.cookie)).status,401);
 assert.equal((await workspace(outsider.cookie)).status,401);
 const current=await session(await issue(founderId));
 assert.equal((await workspace(current.cookie)).status,200);
 revoke(code);
 assert.equal((await workspace(current.cookie)).status,401);
 assert.equal((await session(await issue(founderId))).body.workspace,"member");
 assert.equal((await claim(fixtureCode("3"))).status,403);
 assert.equal(count("staged_founder_roles"),1,"retain historical role for old audit references");
});

test("a failed role grant rolls back the whole redemption, including member creation",async()=>{
 const {sql,claim,provision,count}=boot(),code=fixtureCode("5");
 provision(code);
 sql.exec("CREATE TRIGGER fixture_fail_grant BEFORE INSERT ON staged_founder_roles BEGIN SELECT RAISE(ABORT,'fixture unavailable'); END;");
 assert.equal((await claim(code)).status,503);
 assert.equal(count("members"),0);
 assert.equal(count("staged_founder_roles"),0);
 assert.equal(sql.prepare("SELECT redeemed_at FROM staged_telegram_founder_pairings").get().redeemed_at,null);
});
