import test from "node:test";
import assert from "node:assert/strict";
import {checkEmail,checkPhone,seal,unseal} from "../functions/_lib/private.js";
const raw=new Uint8Array(32);for(let i=0;i<32;i++)raw[i]=i+7;
const env={CONTACT_ENCRYPTION_KEY:btoa(String.fromCharCode(...raw))};
test("private emails are normalized, invalid emails rejected",()=>{
 assert.equal(checkEmail("  Test@Example.com "),"test@example.com");
 assert.throws(()=>checkEmail("person@"),/valid email/);
});
test("international phone normalization and validation",()=>{
 assert.equal(checkPhone("+234 (801) 234-5678"),"+2348012345678");
 assert.throws(()=>checkPhone("08012345678"),/international phone/);
});
test("private contact encryption round-trips and uses randomized IVs",async()=>{
 const a=await seal(env,"+2348012345678"),b=await seal(env,"+2348012345678");
 assert.notEqual(a.iv,b.iv);
 assert.notEqual(a.encrypted,b.encrypted);
 assert.equal(await unseal(env,a.encrypted,a.iv),"+2348012345678");
 assert.equal(await unseal(env,b.encrypted,b.iv),"+2348012345678");
});
test("tampered encrypted contact is rejected",async()=>{
 const a=await seal(env,"user@example.com");
 await assert.rejects(unseal(env,a.encrypted,a.iv.slice(0,-2)+"AA"),/Unable to open/);
});
test("missing encryption configuration refuses to save",async()=>{
 await assert.rejects(seal({},"secret"),/not configured/);
});
