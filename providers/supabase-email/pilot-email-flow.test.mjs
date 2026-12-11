import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { onRequestGet, postWith } from "../../functions/api/email-signin.js";
import { binding } from "../../tests/helpers/d1-sqlite.js";

const origin = "https://emorva.example.test";
const providerOrigin = "https://pilotfixture.supabase.co";
const appEndpoint = origin + "/api/email-signin";
const invited = "pilot@example.test";
const expired = "expired@example.test";
const notInvited = "not-invited@example.test";
const subject = "11099552-c846-46bf-9f41-e80a99965b9f";
const password = "local-only old password";
const replacement = "local-only replacement password";
const descriptions = {
 signup: { file: "confirm-signup.html", title: "Confirm your email", code: "123456" },
 recovery: { file: "reset-password.html", title: "Reset your password", code: "789012" },
};

function renderMessage(type, to) {
 const { file, title, code } = descriptions[type];
 const html = readFileSync(new URL(file, import.meta.url), "utf8");
 const token = /{{\s*\.Token\s*}}/g;
 assert.equal(html.match(token)?.length, 1);
 return { to, type, title, html: html.replace(token, code) };
}

test("closed pilot signup and branded signup/reset work together without network or mail delivery", async t => {
 t.mock.method(globalThis, "fetch", async () => assert.fail("The email fixture must not use the network."));
 const pg = new PGlite();
 const sql = new DatabaseSync(":memory:");
 t.after(async () => { sql.close(); await pg.close(); });
 await pg.exec("CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE supabase_auth_admin");
 await pg.exec(readFileSync(new URL("pilot-signup-guard.sql", import.meta.url), "utf8"));
 await pg.query(
  "INSERT INTO emorva_auth_private.pilot_signup_emails VALUES ($1, now()+interval '1 day'),($2, now()-interval '1 day')",
  [invited, expired],
 );
 await pg.exec("SET ROLE supabase_auth_admin");

 for (const file of ["schema.sql", "0002_member_features.sql", "staged/email-web-session.sql"]) {
  sql.exec(readFileSync(new URL("../../database/" + file, import.meta.url), "utf8"));
 }
 const env = {
  DB: binding(sql),
  EMAIL_SIGNIN_ENABLED: "true",
  EMAIL_PILOT_EMAILS: JSON.stringify([invited]),
  EMORVA_AUTH_URL: providerOrigin,
  EMORVA_AUTH_PUBLISHABLE_KEY: "sb_publishable_only_fixture",
 };
 const outbox = [];
 const calls = [];
 const users = new Map();
 const activeCodes = new Map();
 const safeUser = account => ({ id: subject, email_confirmed_at: account.confirmed ? "2026-01-01T00:00:00Z" : null });
 const mail = (to, type) => {
  outbox.push(renderMessage(type, to));
  activeCodes.set(to + ":" + type, descriptions[type].code);
 };
 const recoveryBearer = "local-fixture-recovery-bearer";
 let recoveryUser;

 // A deliberately injected, in-memory Auth implementation. No request is
 // dispatched to the host in the URL, and no SMTP client exists in this test.
 const provider = async (rawUrl, request) => {
  const url = new URL(rawUrl);
  assert.equal(url.origin, providerOrigin);
  assert.equal(request.redirect, "manual");
  assert.equal(request.headers.apikey, env.EMORVA_AUTH_PUBLISHABLE_KEY);
  const path = url.pathname + url.search;
  assert.equal(request.method, path === "/auth/v1/user" ? "PUT" : "POST");
  const body = JSON.parse(request.body);
  calls.push(path);
  const account = users.get(body.email);

  if (path === "/auth/v1/signup") {
   const { rows } = await pg.query("SELECT public.emorva_before_user_created($1::jsonb) verdict", [
    JSON.stringify({ user: { email: body.email, app_metadata: { provider: "email" } } }),
   ]);
   const fault = rows[0].verdict.error;
   if (fault) return Response.json({ error_code: "hook_rejected", message: fault.message }, { status: fault.http_code });
   assert.equal(account, undefined);
   users.set(body.email, { password: body.password, confirmed: false });
   mail(body.email, "signup");
   return Response.json({ user: { id: subject } });
  }
  if (path === "/auth/v1/recover") {
   if (account?.confirmed) mail(body.email, "recovery");
   return Response.json({});
  }
  if (path === "/auth/v1/verify") {
   const key = body.email + ":" + body.type;
   if (!account || !activeCodes.has(key) || activeCodes.get(key) !== body.token) return Response.json({}, { status: 400 });
   activeCodes.delete(key);
   if (body.type === "signup") account.confirmed = true;
   else {
    assert.equal(body.type, "recovery");
    recoveryUser = account;
   }
   return Response.json({ user: safeUser(account), access_token: body.type === "recovery" ? recoveryBearer : "local-fixture-confirm-bearer" });
  }
  if (path === "/auth/v1/token?grant_type=password") {
   if (!account?.confirmed || account.password !== body.password) return Response.json({}, { status: 400 });
   return Response.json({ user: safeUser(account), access_token: "local-fixture-login-bearer" });
  }
  if (path === "/auth/v1/user") {
   assert.equal(request.headers.authorization, "Bearer " + recoveryBearer);
   assert.ok(recoveryUser);
   recoveryUser.password = body.password;
   const result = safeUser(recoveryUser);
   recoveryUser = undefined;
   return Response.json(result);
  }
  assert.fail("Unexpected fixture auth operation: " + path);
 };

 const post = postWith(provider);
 const submit = (action, email = invited, extra = {}) => post({
  env,
  request: new Request(appEndpoint, {
   method: "POST",
   headers: { origin, "content-type": "application/json" },
   body: JSON.stringify({ action, email, ...extra }),
  }),
 });
 const signedIn = async cookie => {
  const request = new Request(appEndpoint, { headers: { cookie } });
  return (await (await onRequestGet({ env, request })).json()).signedIn;
 };
 const session = response => {
  const cookie = response.headers.get("set-cookie");
  assert.match(cookie, /^__Host-emorva-email=[0-9a-f]{64};/);
  assert.match(cookie, /Secure; HttpOnly; SameSite=Strict/);
  return cookie.split(";")[0];
 };
 const memberCount = () => sql.prepare("SELECT count(*) n FROM members").get().n;

 // Direct provider signup must be denied even in the absence of the Pages filter.
 for (const email of [expired, notInvited]) {
  assert.equal((await provider(providerOrigin + "/auth/v1/signup", {
   method: "POST", redirect: "manual", headers: { apikey: env.EMORVA_AUTH_PUBLISHABLE_KEY },
   body: JSON.stringify({ email, password }),
  })).status, 403);
 }
 assert.equal(outbox.length, 0);
 const beforeBlocked = calls.length;
 assert.deepEqual(await (await submit("signup", notInvited, { password })).json(), { checkEmail: true });
 assert.deepEqual(await (await submit("recover", notInvited)).json(), { checkEmail: true });
 assert.equal(calls.length, beforeBlocked);
 assert.equal(users.size, 0);
 assert.equal(memberCount(), 0);

 assert.deepEqual(await (await submit("signup", " PILOT@EXAMPLE.TEST ", { password })).json(), { checkEmail: true });
 assert.equal(outbox.length, 1);
 assert.deepEqual({ to: outbox[0].to, type: outbox[0].type, title: outbox[0].title },
  { to: invited, type: "signup", title: "Confirm your email" });
 assert.match(outbox[0].html, /<h1>Confirm your email<\/h1>/);
 assert.equal(outbox[0].html.match(/123456/g)?.length, 1);
 assert.doesNotMatch(outbox[0].html, /789012|{{|https?:\/\/|local-fixture/);
 assert.equal(memberCount(), 0);
 assert.equal((await submit("login", invited, { password })).status, 401);
 const confirm = await submit("confirm", invited, { code: descriptions.signup.code });
 assert.equal(confirm.status, 200);
 assert.deepEqual(await confirm.json(), { signedIn: true });
 const confirmedSession = session(confirm);
 assert.equal(await signedIn(confirmedSession), true);
 assert.equal((await submit("confirm", invited, { code: descriptions.signup.code })).status, 401);
 const login = await submit("login", invited, { password });
 const secondSession = session(login);
 assert.notEqual(secondSession, confirmedSession);
 assert.equal(await signedIn(secondSession), true);

 assert.deepEqual(await (await submit("recover")).json(), { checkEmail: true });
 assert.equal(outbox.length, 2);
 assert.deepEqual({ to: outbox[1].to, type: outbox[1].type, title: outbox[1].title },
  { to: invited, type: "recovery", title: "Reset your password" });
 assert.match(outbox[1].html, /<h1>Reset your password<\/h1>/);
 assert.equal(outbox[1].html.match(/789012/g)?.length, 1);
 assert.doesNotMatch(outbox[1].html, /123456|{{|https?:\/\/|local-fixture/);
 assert.equal((await submit("reset", invited, { code: descriptions.signup.code, password: replacement })).status, 401);
 const reset = await submit("reset", invited, { code: descriptions.recovery.code, password: replacement });
 assert.equal(reset.status, 200);
 assert.deepEqual(await reset.json(), { passwordUpdated: true });
 assert.match(reset.headers.get("set-cookie"), /Max-Age=0/);
 assert.equal(await signedIn(confirmedSession), false);
 assert.equal(await signedIn(secondSession), false);
 assert.equal((await submit("reset", invited, { code: descriptions.recovery.code, password: replacement })).status, 401);
 assert.equal((await submit("login", invited, { password })).status, 401);
 assert.equal(await signedIn(session(await submit("login", invited, { password: replacement }))), true);
 assert.equal(memberCount(), 1);
 assert.equal(sql.prepare("SELECT adult_assurance_status FROM members").get().adult_assurance_status, "unverified");
 assert.equal(outbox.length, 2);
});
