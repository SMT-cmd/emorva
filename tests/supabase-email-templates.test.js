import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

test("signup and recovery emails match the app’s six-digit code flow",()=>{
 for(const file of ["confirm-signup.html","reset-password.html"]){
  const html=readFileSync(new URL("../providers/supabase-email/"+file,import.meta.url),"utf8");
  assert.match(html,/Emorva/);
  assert.equal(html.match(/{{\s*\.Token\s*}}/g)?.length,1);
  assert.doesNotMatch(html,/ConfirmationURL|TokenHash|<a\b|<script\b/i);
 }
});
