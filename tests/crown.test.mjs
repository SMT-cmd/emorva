import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { createHmac } from "node:crypto";
import { quote, reserve, reconcile, leaderboard } from "../functions/_lib/crown.js";

function setup() {
  const sql = new DatabaseSync(":memory:");
  sql.exec(readFileSync(new URL("../database/crown-preview.sql", import.meta.url), "utf8"));
  sql.exec(`INSERT INTO crown_rounds VALUES ('demo',100,300,1);
    INSERT INTO crown_entries VALUES
    ('demo','a','1','A','one',90,99,NULL),
    ('demo','b','2','B','two',90,99,NULL),
    ('demo','c','3','C','three',90,NULL,NULL);`);
  const db = {
    prepare: (q) => ({
      bind: (...args) => ({
        first: () => sql.prepare(q).get(...args),
        all: () => ({ results: sql.prepare(q).all(...args) }),
      }),
    }),
  };
  const order = (slug = "a", t = 100) => reserve(db, "demo", slug, 1000, t);
  const send = (o, overrides = {}, time = 200, sig) => {
    const data = { reference: o.reference, status: "success", amount: o.amount, currency: o.currency };
    const signature = sig ?? createHmac("sha256", "fixture").update(JSON.stringify(data)).digest("hex");
    return reconcile(
      db,
      { event: "charge.success", data },
      signature,
      "fixture",
      async () => ({ ...data, ...overrides }),
      time,
    );
  };
  return { sql, order, send, list: () => leaderboard(db, "demo") };
}
test("whole vote pricing", () => {
  assert.equal(quote(1000).amount, 50000);
  for (const v of [0, -1, 1.5, "5", 1001, 10000, 100001, NaN]) assert.throws(() => quote(v));
});
test("closed rounds, pending and withdrawn entries cannot take orders", async () => {
  const { sql, order, list } = setup();
  assert.deepEqual(
    (await list()).map((e) => e.position),
    [1, 1],
  );
  await assert.rejects(order("a", 99));
  await assert.rejects(order("a", 300));
  await assert.rejects(order("c"));
  sql.exec("UPDATE crown_entries SET withdrawn_ms=100 WHERE slug='a'");
  await assert.rejects(order());
  sql.exec("UPDATE crown_rounds SET enabled=0");
  await assert.rejects(order("b"));
});
test("concurrent delivery counts once and a reversal cannot be replayed", async () => {
  const { sql, order, send, list } = setup();
  const o = await order();
  assert.deepEqual((await Promise.all([send(o), send(o)])).sort(), ["counted", "duplicate"]);
  assert.deepEqual(
    (await list()).map((e) => e.votes),
    [1000, 0],
  );
  sql.exec("UPDATE crown_orders SET reversed_ms=210");
  assert.equal(await send(o), "review");
  assert.equal((await list())[0].votes, 0);
});
test("bad signatures, wrong provider details, late transfers and withdrawn consent", async () => {
  const { sql, order, send, list } = setup();
  const o = await order();
  assert.equal(await send(o, {}, 200, "0".repeat(64)), "rejected");
  for (const change of [
    { currency: "USD" },
    { amount: 500 },
    { reference: "other" },
    { status: "pending" },
  ])
    assert.equal(await send(o, change), "review");
  assert.equal(await send(o, {}, 300), "review");
  sql.exec("UPDATE crown_entries SET withdrawn_ms=190 WHERE slug='a'");
  assert.equal(await send(o), "review");
  assert.deepEqual(
    (await list()).map((e) => e.slug),
    ["b"],
  );
});

import { onRequestGet } from "../functions/vote/[round]/[slug].js";
test("isolated preview requires opt-in and only displays approved public fields", async () => {
  const { sql } = setup();
  const args = {
    env: {},
    params: { round: "demo", slug: "a" },
    request: new Request("https://example.org/vote/demo/a?votes=1000"),
  };
  assert.equal((await onRequestGet(args)).status, 404);
  sql.exec(
    "UPDATE crown_entries SET display_name='<script>X</script>',photo_key='a.webp' WHERE slug='a'",
  );
  args.env = {
    CROWN_PREVIEW: "enabled",
    CROWN_PREVIEW_DB: {
      prepare: (q) => ({
        bind: (id) => ({
          first: () => sql.prepare(q).get(id),
          all: () => ({ results: sql.prepare(q).all(id) }),
        }),
      }),
    },
  };
  const page = await (await onRequestGet(args)).text();
  assert.doesNotMatch(page, /₦50,000|Calculate support|Qualification|Leaderboard/);
  assert.match(page, /Share on WhatsApp/);
  assert.match(page, /All contestants/);
  assert.match(page, /og:image/);
  assert.match(page, /og:image:type" content="image\/webp"/);
  assert.match(page, /name="twitter:card" content="summary_large_image"/);
  assert.match(page, /rel="canonical" href="https:\/\/example.org\/vote\/demo\/a"/);
  assert.doesNotMatch(page, /<script>|member_id/);
  args.params.slug = "c";
  assert.equal((await onRequestGet(args)).status, 404);
});

import { onRequestGet as getCrown } from "../functions/api/crown.js";
import { practice } from "../functions/_lib/crown-practice.js";
import { sandbox } from "../functions/_lib/crown-checkout.js";
test("production never shows practice entries or accepts sandbox payment credentials", async()=>{
 for(const origin of ["https://emorva.afrinethub.com.ng","https://emorva.pages.dev"]){
  assert.equal(practice(new URL(origin)),false);
  const db={prepare(){throw Error("Production must not query the practice database");}};
  const response=await getCrown({env:{DB:db},request:new Request(origin+"/api/crown")});
  assert.deepEqual(await response.json(),{phase:"unavailable",entries:[]});
  const mistaken={CROWN_PREVIEW:"enabled",CROWN_PREVIEW_DB:db,CROWN_SANDBOX_ORIGIN:origin,CROWN_KORA_TEST_SECRET:"sk_test_syntheticFixture"};
  assert.equal(sandbox(mistaken,origin),false);
  assert.deepEqual(await (await getCrown({env:mistaken,request:new Request(origin+"/api/crown")})).json(),{phase:"unavailable",entries:[]});
  assert.equal((await onRequestGet({env:mistaken,request:new Request(origin+"/vote/demo/test"),params:{round:"demo",slug:"test"}})).status,404);
 }
 assert.equal(practice(new URL("https://work-crown-voting-preview-20.emorva.pages.dev")),true);
});
