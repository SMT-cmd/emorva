import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import assert from "node:assert/strict";
import {test} from "node:test";
const {PGlite}=await import(process.env.PGLITE_PATH?pathToFileURL(process.env.PGLITE_PATH).href:"@electric-sql/pglite");

test("pilot signup hook is repeatable, restricted, and denies unlisted, expired and non-email signups",async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await db.exec("CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE supabase_auth_admin");
 const migration=readFileSync(new URL("pilot-signup-guard.sql",import.meta.url),"utf8");
 await db.exec(migration);await db.exec(migration);
 await db.exec("INSERT INTO emorva_auth_private.pilot_signup_emails VALUES ('pilot@example.test',now()+interval '1 day'),('old@example.test',now()-interval '1 day')");
 for(const role of ["anon","authenticated","service_role"]){
  await db.exec("SET ROLE "+role);
  await assert.rejects(db.query("SELECT public.emorva_before_user_created('{}'::jsonb)"),/permission denied/);
  await assert.rejects(db.query("SELECT * FROM emorva_auth_private.pilot_signup_emails"),/permission denied/);
  await db.exec("RESET ROLE");
 }
 await db.exec("SET ROLE supabase_auth_admin");
 await assert.rejects(db.exec("UPDATE emorva_auth_private.pilot_signup_emails SET expires_at=now()"),/permission denied/);
 for(const [email,provider,allowed] of [["pilot@example.test","email",true],[" PILOT@EXAMPLE.TEST ","email",true],["old@example.test","email",false],["unknown@example.test","email",false],["pilot@example.test","google",false],[null,"email",false]]){
  const {rows}=await db.query("SELECT public.emorva_before_user_created($1::jsonb) verdict",[JSON.stringify({user:{email,app_metadata:{provider}}})]);
  if(allowed)assert.deepEqual(rows[0].verdict,{});
  else assert.equal(rows[0].verdict.error.http_code,403);
 }
});
