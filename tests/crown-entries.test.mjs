import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { binding } from "./helpers/d1-sqlite.js";
import { submitEntry, moderate } from "../functions/_lib/crown-entries.js";
import { leaderboard } from "../functions/_lib/crown.js";
import { onRequestGet } from "../functions/api/crown.js";
function setup(t) {
  const sql = new DatabaseSync(":memory:");
  t.after(() => sql.close());
  sql.exec(
    readFileSync(
      new URL("../database/crown-preview.sql", import.meta.url),
      "utf8",
    ),
  );
  sql.exec("INSERT INTO crown_rounds VALUES('winter',1,4000000000000,1)");
  const db = binding(sql);
  const input = {
    name: "Entrant",
    consent: true,
    photo:
      "data:image/jpeg;base64," +
      readFileSync(
        new URL("../public/assets/portrait.jpg", import.meta.url),
      ).toString("base64"),
  };
  const send = (endpoint = "") =>
    onRequestGet({
      request: new Request("https://example.org/api/crown" + endpoint),
      env: { CROWN_PREVIEW_DB: db, CROWN_PREVIEW: "enabled" },
    });
  return { sql, db, send, input };
}
test("preview is opt-in, founder access is required and anonymous posts are refused", async (t) => {
  const { db, send } = setup(t);
  const request = new Request("https://example.org/api/crown");
  assert.equal(
    (await (await onRequestGet({ request, env: {} })).json()).phase,
    "unavailable",
  );
  assert.notEqual((await send("?manage=1")).status, 200);
  const r = await onRequestGet({
    request: new Request(request, { method: "POST", body: "{}" }),
    env: { CROWN_PREVIEW_DB: db, CROWN_PREVIEW: "enabled" },
  });
  assert.equal(r.status, 403);
});
test("approval publishes only consented contest media; withdrawal deletes it", async (t) => {
  const { db, sql, input, send } = setup(t);
  const add = (x) => submitEntry(db, "winter", { id: "member-A" }, x, 10);
  await assert.rejects(add({ ...input, consent: false }));
  await assert.rejects(add({ ...input, name: "@phone" }));
  await assert.rejects(add({ ...input, photo: "data:image/jpeg;base64,AAA=" }));
  const slug = await add(input);
  await assert.rejects(add(input));
  const url =
    "?photo=" +
    sql.prepare("select photo_key from crown_entries").get().photo_key;
  assert.equal((await send(url)).status, 404);
  assert.equal((await leaderboard(db, "winter")).length, 0);
  await moderate(db, "winter", slug, "approve", "owner", 12);
  assert.equal((await send(url)).status, 200);
  const publicData = await (await send()).json();
  assert.equal(publicData.entries.length, 1);
  assert.ok(!JSON.stringify(publicData).includes("member-A"));
  await assert.rejects(moderate(db, "winter", slug, "withdraw", "other", 14));
  await moderate(db, "winter", slug, "withdraw", "member-A", 15);
  assert.equal((await send(url)).status, 404);
  assert.equal(sql.prepare("select count(*) n from crown_photos").get().n, 0);
  assert.equal((await leaderboard(db, "winter")).length, 0);
});

import {
  initialize,
  notify,
  sandbox,
} from "../functions/_lib/crown-checkout.js";
import { createHmac } from "node:crypto";
test("test checkout quotes on server and only a signed, independently confirmed order counts", async (t) => {
  const { db, input } = setup(t);
  const slug = await submitEntry(db, "winter", { id: "member-A" }, input, 10);
  await moderate(db, "winter", slug, "approve", "founder", 20);
  const origin = "https://preview.example.org",
    secret = "sk_test_only_a_fixture";
  const env = {
    CROWN_PREVIEW: "enabled",
    CROWN_PREVIEW_DB: db,
    CROWN_KORA_TEST_SECRET: secret,
    CROWN_SANDBOX_ORIGIN: origin,
  };
  assert.equal(
    sandbox({ ...env, CROWN_KORA_TEST_SECRET: "sk_live_example" }, origin),
    false,
  );
  assert.equal(sandbox(env, "https://wrong.example.org"), false);
  let ref;
  const url = await initialize(
    env,
    origin,
    { slug, round: "winter", votes: 10, email: "qa@example.org", amount: 1 },
    async (key, path, body) => {
      assert.equal(path, "initialize");
      assert.equal(body.amount, 500);
      ref = body.reference;
      return {
        reference: ref,
        checkout_url: "https://checkout.korapay.com/example/pay",
      };
    },
  );
  assert.match(url, /korapay.com/);
  const data = {
    reference: ref,
    currency: "NGN",
    amount: 500,
    status: "success",
  };
  const signature = createHmac("sha256", secret)
    .update(JSON.stringify(data))
    .digest("hex");
  const send = (provider) =>
    notify(env, origin, { event: "charge.success", data }, signature, provider);
  assert.equal(
    await send(async () => ({ ...data, amount: "50.00" })),
    "review",
  );
  assert.equal(
    await send(async () => ({ ...data, amount: "500.00" })),
    "counted",
  );
  assert.equal(await send(async () => data), "duplicate");
  assert.equal((await leaderboard(db, "winter"))[0].votes, 10);
});

test("D1 number-array photo rows return exact JPEG bytes and fail closed on corrupt data", async (t) => {
 const {db,sql,input}=setup(t);
 const slug=await submitEntry(db,"winter",{id:"fixture-member"},input,10);
 const key=sql.prepare("SELECT photo_key FROM crown_entries").get().photo_key;
 const expected=Buffer.from(input.photo.slice(23),"base64");
 let invalid=false;
 const cloudflare={
  ...db,
  prepare(query){
   const statement=db.prepare(query);
   return {bind(...args){
    const bound=statement.bind(...args);
    return {...bound,first:async()=>{
     const row=await bound.first();
     return row&&Object.hasOwn(row,"jpeg")?{...row,jpeg:invalid?[]:Array.from(row.jpeg)}:row;
    }};
   }};
  }
 };
 const get=()=>onRequestGet({env:{CROWN_PREVIEW_DB:cloudflare,CROWN_PREVIEW:"enabled"},request:new Request("https://example.org/api/crown?photo="+key)});
 assert.equal((await get()).status,404);
 await moderate(db,"winter",slug,"approve","fixture-founder",20);
 const response=await get();
 assert.equal(response.status,200);
 assert.equal(response.headers.get("content-type"),"image/jpeg");
 assert.ok(response.headers.get("cache-control").includes("no-store"));
 const actual=Buffer.from(await response.arrayBuffer());
 assert.equal(actual.length,expected.length);
 assert.ok(actual.equals(expected));
 invalid=true;
 assert.equal((await get()).status,404);
 invalid=false;
 await moderate(db,"winter",slug,"withdraw","fixture-member",30);
 assert.equal((await get()).status,404);
});

test("declining an entry removes the private image without publishing it", async (t) => {
  const { sql, db, input } = setup(t);
  const slug = await submitEntry(db, "winter", { id: "member-B" }, input, 10);
  await moderate(db, "winter", slug, "decline", "founder", 20);
  assert.equal(
    sql.prepare("SELECT decision FROM crown_reviews").get().decision,
    "decline",
  );
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM crown_photos").get().n, 0);
  await assert.rejects(moderate(db, "winter", slug, "approve", "founder", 30));
  assert.equal((await leaderboard(db, "winter")).length, 0);
});

test("Practice is isolated, shared without login, idempotent, and removable by its owner", async (t) => {
  const { sql, db, input } = setup(t);
  sql.exec("PRAGMA foreign_keys=ON;");
  sql.exec(
    readFileSync(
      new URL("../database/crown-practice.sql", import.meta.url),
      "utf8",
    ),
  );
  const origin = "https://work-crown-voting-preview-20.emorva.pages.dev";
  const send = (body, cookie = "", suffix = "") =>
    onRequestGet({
      env: { DB: db },
      request: new Request(origin + "/api/crown" + suffix, {
        method: body ? "POST" : "GET",
        headers: { origin, cookie, "content-type": "application/json" },
        body: body ? JSON.stringify({ round: "practice", ...body }) : undefined,
      }),
    });
  const initial = await send();
  const cookie = initial.headers.get("set-cookie").split(";")[0];
  assert.equal(
    (await send({ ...input, action: "enter", consent: false }, cookie)).status,
    400,
  );
  assert.equal((await send({ ...input, action: "enter" }, cookie)).status, 200);
  const mine = await (await send(null, cookie)).json();
  const slug = mine.slug;
  assert.ok(slug);
  const photo = "?photo=" + mine.entries[0].photo_key;
  assert.equal((await send(null, "", photo)).status, 200);
  const vote = {
    action: "vote",
    votes: 1000,
    token: crypto.randomUUID(),
    slug,
  };
  for (const votes of [0, -1, 3.1, 1001, 10000, 100001])
    assert.equal((await send({ ...vote, votes })).status, 400);
  assert.equal((await send(vote)).status, 200);
  assert.equal((await send(vote)).status, 200);
  assert.throws(()=>sql.prepare("INSERT INTO crown_practice_votes VALUES(?,?,?,?)").run(crypto.randomUUID(),slug,1001,Date.now()),/Maximum 1000/);
  const publicBoard = await (await send()).json();
  assert.equal(publicBoard.entries[0].votes, 1000);
  assert.equal(publicBoard.mine, null);
  assert.equal(publicBoard.entries[0].needed,500);
  assert.equal(publicBoard.entries[0].qualified,false);
  for(const n of [499,1,1000]){
    assert.equal((await send({...vote,token:crypto.randomUUID(),votes:n})).status,200);
    const [entry]=(await(await send()).json()).entries;
    assert.equal(entry.qualified,n!==499);
    assert.equal(entry.needed,n===499?1:0);
  }
  assert.equal((await(await send()).json()).entries[0].votes,2500);
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM crown_orders").get().n, 0);
  const withdraw = { action: "withdraw", slug };
  assert.equal((await send(withdraw)).status, 403);
  assert.equal((await send(withdraw, cookie)).status, 200);
  assert.equal((await send(null, "", photo)).status, 404);
  assert.equal((await send(vote)).status, 409);
  assert.equal(
    sql.prepare("SELECT COUNT(*) n FROM crown_practice_votes").get().n,
    0,
  );
  const production = await onRequestGet({
    env: { DB: db },
    request: new Request("https://emorva.pages.dev/api/crown"),
  });
  const state=await production.json();
  assert.deepEqual(state,{phase:"unavailable",entries:[]});
});

test("Retired production practice cannot publish entries or votes and only the owner can withdraw",async t=>{
 const {db,sql,input}=setup(t);
 sql.exec(readFileSync(new URL("../database/crown-practice.sql",import.meta.url),"utf8"));
 sql.exec("CREATE TABLE members(id TEXT PRIMARY KEY,status TEXT); INSERT INTO members VALUES ('first','active'),('other','active'); CREATE TABLE email_web_sessions(member_id TEXT, token_hash TEXT, expires_at INTEGER)");
 const origin="https://emorva.afrinethub.com.ng";
 const env={DB:db,EMAIL_SIGNIN_ENABLED:"true",EMORVA_AUTH_URL:"https://test.supabase.co",EMORVA_AUTH_PUBLISHABLE_KEY:"sb_publishable_example"};
 const session=async id=>{
   const token=crypto.randomUUID().replaceAll("-","").repeat(2);
   const hash=Buffer.from(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token))).toString("hex");
   sql.prepare("INSERT INTO email_web_sessions VALUES (?,?,?)").run(id,hash,9999999999);
   return "__Host-emorva-email="+token;
 };
 const send=(cookie="",data,path="")=>onRequestGet({env,request:new Request(origin+"/api/crown"+path,{method:data?"POST":"GET",headers:{cookie,origin,"content-type":"application/json"},body:data?JSON.stringify({round:"practice",...data}):undefined})});
 const owner=await session("first"), second=await session("other"), enter={action:"enter",...input};
 assert.equal((await send("",enter)).status,404);
 assert.equal((await send(owner,enter)).status,404);
 assert.deepEqual(await (await send(owner)).json(),{phase:"unavailable",entries:[]});
 const slug="0123456789abcdefabcd";
 const hash=Buffer.from(await crypto.subtle.digest("SHA-256",new TextEncoder().encode("member:first"))).toString("hex");
 sql.prepare("INSERT INTO crown_practice VALUES (?,?,?,?,?,?,?)").run(slug,hash,"Former practice member","old-photo",Buffer.alloc(128),Date.now(),Date.now()+60000);
 assert.equal((await send("",null,"?photo=old-photo")).status,404);
 assert.equal((await send("",{action:"vote",votes:2,slug,token:crypto.randomUUID()})).status,404);
 assert.equal((await send(second,{action:"withdraw",slug},"?retiredPractice=1")).status,404);
 assert.equal((await send(owner,{action:"withdraw",slug},"?retiredPractice=1")).status,200);
 assert.equal(sql.prepare("SELECT count(*) n FROM crown_practice").get().n,0);
 assert.equal(sql.prepare("SELECT count(*) n FROM crown_orders").get().n,0);
});
