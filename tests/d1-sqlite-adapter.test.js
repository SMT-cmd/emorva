import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {binding} from "./helpers/d1-sqlite.js";

test("SQLite D1 fixtures bind repeated numbered parameters like D1",async t=>{
 const raw=new DatabaseSync(":memory:");
 t.after(()=>raw.close());
 const db=binding(raw);
 assert.deepEqual(await db.prepare("SELECT ?1 + ?2 + ?1 AS total").bind(3,4).first(),{total:10});
 assert.deepEqual(await db.prepare("SELECT ? + ? AS total").bind(3,4).first(),{total:7});
 raw.exec("CREATE TABLE fixture(a TEXT,b TEXT)");
 await db.prepare("INSERT INTO fixture VALUES (?2,?1)").bind("first","second").run();
 assert.deepEqual((await db.prepare("SELECT * FROM fixture WHERE a=?2 AND b=?1").bind("first","second").all()).results,[{a:"second",b:"first"}]);
});
