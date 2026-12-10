import {test} from "node:test";
import assert from "node:assert/strict";
import {createHmac} from "node:crypto";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {binding} from "./helpers/d1-sqlite.js";
import {onRequestPost as report} from "../functions/api/member-report.js";

test("signed members can report an existing connection without recording private content or duplicate reports",async()=>{
 const sql=new DatabaseSync(":memory:");
 for(const f of ["schema.sql","0002_member_features.sql"])sql.exec(readFileSync(new URL("../database/"+f,import.meta.url),"utf8"));
 sql.exec(`INSERT INTO members(id,telegram_user_id,status) VALUES ('reporter','123','active'),('other','124','active'),('unrelated','125','active');
 INSERT INTO introduction_requests(id,requester_id,recipient_id,intent_id,state,expires_at) VALUES('fixture','reporter','other','fwb','requested','2030-10-01');`);
 const env={DB:binding(sql),TELEGRAM_BOT_TOKEN:"synthetic-bot",MEMBER_REPORTS_ENABLED:"true",REPORT_REVIEW_ENABLED:"true"};
 const params=new URLSearchParams({auth_date:String(Math.floor(Date.now()/1000)),user:JSON.stringify({id:123})});
 const values=[...params].map(([k,v])=>k+"="+v).sort().join("\n");
 params.set("hash",createHmac("sha256",createHmac("sha256","WebAppData").update(env.TELEGRAM_BOT_TOKEN).digest()).update(values).digest("hex"));
 const submit=(memberId,origin="https://emorva.example",kind="unsafe_behavior",connectionId)=>report({env,request:new Request("https://emorva.example/api/member-report",{method:"POST",headers:{origin,"content-type":"application/json",authorization:"tma "+params.toString()},body:JSON.stringify({memberId,connectionId,kind,privateText:"not logged"})})});
 assert.equal((await submit("other","https://not-emorva.example")).status,403);
 assert.equal((await submit("unrelated")).status,409);
 assert.equal((await submit("reporter")).status,400);
 assert.equal((await submit("other")).status,200);
 assert.equal((await submit(undefined,undefined,undefined,"fixture")).status,200);
 assert.equal((await submit(undefined,undefined,undefined,"unknown")).status,409);
 assert.equal((await submit("other")).status,200);
 assert.deepEqual({...sql.prepare("SELECT reporter_id,reported_member_id,kind,state FROM reports").get()},{reporter_id:"reporter",reported_member_id:"other",kind:"unsafe_behavior",state:"open"});
 assert.equal(sql.prepare("SELECT count(*) n FROM reports").get().n,1);
});
