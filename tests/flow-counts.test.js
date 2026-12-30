import {test} from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {recordFlow} from "../functions/_lib/flow-counts.js";
test("aggregate upload outcomes without member identifiers or payloads",async()=>{
 const db=new DatabaseSync(":memory:");db.exec(readFileSync("database/staged/community.sql","utf8"));
 const tasks=[],ctx={request:{method:"POST"},waitUntil:x=>tasks.push(x),env:{DB:{prepare:s=>({bind:(...a)=>({run:async()=>db.prepare(s).run(...a)})})}}};
 for(const code of [413,413,200])recordFlow(ctx,"/api/member-portrait",code);
 recordFlow(ctx,"/api/untracked",500);await Promise.all(tasks);
 assert.deepEqual(db.prepare("SELECT status,hits FROM community_flow_counts ORDER BY status").all().map(x=>[x.status,x.hits]),[[200,1],[413,2]]);
 db.close();
});
