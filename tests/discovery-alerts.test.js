import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {withSigner,validEndpoint,sendAlert,publicKey} from "../functions/_lib/browser-alerts.js";
import {notifyMember} from "../functions/_lib/notifications.js";
const sql=name=>readFileSync(new URL("../database/staged/"+name+".sql",import.meta.url),"utf8");
function setup(){
 const db=new DatabaseSync(":memory:");
 db.exec("CREATE TABLE members(id TEXT PRIMARY KEY,status,adult_assurance_status,identity_status,telegram_user_id);CREATE TABLE member_profiles(member_id TEXT PRIMARY KEY,public_name,age_years,visibility,permits_invites);CREATE TABLE member_intents(member_id,intent_id,enabled);");
 db.exec(sql("free-availability"));db.exec(sql("discovery-waiting"));db.exec(sql("browser-alerts"));
 db.exec("INSERT INTO members VALUES('a','pending','unverified','pending',NULL); INSERT INTO member_profiles VALUES ('a','Example',25,'hidden',0); INSERT INTO member_intents VALUES('a','dating',1)");
 return db;
}
for(const first of ["age","telegram"])test("Auto discovery after "+first+" first, with pause preserved",()=>{
 const d=setup(),count=()=>d.prepare("select count(*) n from member_free_availability").get().n;
 const age="UPDATE members SET status='active',adult_assurance_status='passed'",tg="UPDATE members SET telegram_user_id='123'";
 d.exec("insert into discovery_waiting values('a')");d.exec(first==="age"?age:tg);
 assert.equal(count(),0);d.exec(first==="age"?tg:age);assert.equal(count(),1);
 assert.equal(d.prepare("select count(*) n from discovery_waiting").get().n,0);
 d.exec("DELETE FROM member_free_availability");d.exec(tg);d.exec(age);assert.equal(count(),0);d.close();
});
test("No retroactive opt-in or accidental publication",()=>{
 const d=setup();
 d.exec("UPDATE members SET status='active',adult_assurance_status='passed',telegram_user_id='123'");
 const visible=()=>d.prepare("SELECT visibility FROM member_profiles").get().visibility;
 assert.equal(visible(),"hidden");
 d.exec("UPDATE member_intents SET enabled=0;INSERT INTO discovery_waiting VALUES('a')");
 assert.equal(visible(),"hidden");
 d.exec("UPDATE member_profiles SET visibility='hidden';UPDATE member_intents SET enabled=1;UPDATE members SET telegram_user_id='234'");
 assert.equal(visible(),"hidden");
 d.exec("INSERT INTO discovery_waiting VALUES('a')");assert.equal(visible(),"discovery");d.close();
});
const endpoint="https://fcm.googleapis.com/fcm/send/example-token";
test("Push endpoints restricted to approved providers",()=>{
 for(const e of ["http://localhost/private","https://fcm.googleapis.com.evil.example/fcm/send/123","https://fcm.googleapis.com/other/path","https://127.0.0.1/fcm/send/secret","https://user@fcm.googleapis.com/fcm/send/token"])assert.equal(validEndpoint(e),false);
 for(const e of [endpoint,"https://web.push.apple.com/abcdef012345","https://updates.push.services.mozilla.com/wpush/v2/example"])assert.equal(validEndpoint(e),true);
});
test("Empty signed alerts, no Telegram dependency, expired subscription cleanup",async t=>{
 const d=setup(),k=await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},true,["sign","verify"]);
 d.prepare("INSERT INTO browser_alert_signer VALUES(1,?)").run(JSON.stringify(await crypto.subtle.exportKey("jwk",k.privateKey)));
 const env={DB:{prepare:q=>({first:async()=>d.prepare(q).get(),bind:(...p)=>({all:async()=>({results:d.prepare(q).all(...p)}),run:async()=>d.prepare(q).run(...p)})})}};
 const signer=await withSigner(env);
 d.prepare("insert into browser_alerts(endpoint,member_id) values(?,'a')").run(endpoint);
 let calls=0;
 t.mock.method(globalThis,"fetch",async(url,init)=>{
  calls++;assert.equal(url,endpoint);assert.equal(init.body,undefined);assert.equal(init.redirect,"error");
  const [token,key]=init.headers.Authorization.slice(8).split(", k=");
  assert.equal(key,publicKey(signer));
  const [h,p,s]=token.split(".");
  assert.equal(JSON.parse(Buffer.from(p,"base64url")).aud,new URL(endpoint).origin);
  assert.ok(await crypto.subtle.verify({name:"ECDSA",hash:"SHA-256"},k.publicKey,Buffer.from(s,"base64url"),Buffer.from(h+"."+p)));
  return new Response(null,{status:calls===1?201:410});
 });
 assert.equal(await notifyMember(env,"a","private text"),false);assert.equal(calls,0);
 d.exec("UPDATE members SET status='active',adult_assurance_status='passed'");
 assert.equal(await notifyMember(env,"a","private text"),true);assert.equal(calls,1);
 assert.equal(await sendAlert(signer,"a",endpoint),false);
 assert.equal(d.prepare("select count(*) n from browser_alerts").get().n,0);d.close();
});
