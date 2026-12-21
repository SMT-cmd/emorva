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
  sql.exec(readFileSync(new URL("../database/crown-preview.sql", import.meta.url), "utf8"));
  sql.exec("INSERT INTO crown_rounds VALUES('winter',1,4000000000000,1)");
  const db = binding(sql);
  const input = {
    name: "Entrant",
    consent: true,
    photo:
      "data:image/jpeg;base64," +
      readFileSync(new URL("../public/assets/portrait.jpg", import.meta.url)).toString("base64"),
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
  assert.equal((await (await onRequestGet({ request, env: {} })).json()).phase, "unavailable");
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
  const url = "?photo=" + sql.prepare("select photo_key from crown_entries").get().photo_key;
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

import { initialize, notify, sandbox } from "../functions/_lib/crown-checkout.js";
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
  assert.equal(sandbox({ ...env, CROWN_KORA_TEST_SECRET: "sk_live_example" }, origin), false);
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
      return { reference: ref, checkout_url: "https://checkout.korapay.com/example/pay" };
    },
  );
  assert.match(url, /korapay.com/);
  const data = { reference: ref, currency: "NGN", amount: 500, status: "success" };
  const signature = createHmac("sha256", secret).update(JSON.stringify(data)).digest("hex");
  const send = (provider) => notify(env, origin, { event: "charge.success", data }, signature, provider);
  assert.equal(await send(async () => ({ ...data, amount: "50.00" })), "review");
  assert.equal(await send(async () => ({ ...data, amount: "500.00" })), "counted");
  assert.equal(await send(async () => data), "duplicate");
  assert.equal((await leaderboard(db, "winter"))[0].votes, 10);
});

test("declining an entry removes the private image without publishing it", async (t) => {
  const { sql, db, input } = setup(t);
  const slug = await submitEntry(db, "winter", { id: "member-B" }, input, 10);
  await moderate(db, "winter", slug, "decline", "founder", 20);
  assert.equal(sql.prepare("SELECT decision FROM crown_reviews").get().decision, "decline");
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM crown_photos").get().n, 0);
  await assert.rejects(moderate(db, "winter", slug, "approve", "founder", 30));
  assert.equal((await leaderboard(db, "winter")).length, 0);
});
