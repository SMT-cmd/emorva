import {test} from "node:test";
import assert from "node:assert/strict";
import {bodyJson,boundedBody} from "../functions/_lib/auth.js";
import {onRequestPost as link} from "../functions/api/agent-onboarding-link.js";
import {onRequestPost as early} from "../functions/api/early-access.js";

const encode=s=>new TextEncoder().encode(s);
const mk=(chunks,headers={})=>{
 let pulled=0,cancelled=false;
 const stream=new ReadableStream({pull(controller){
  if(pulled===chunks.length)controller.close();
  else controller.enqueue(chunks[pulled++]);
 },cancel(){cancelled=true;}},{highWaterMark:0});
 return {request:new Request("https://example.invalid/api",{method:"POST",body:stream,duplex:"half",headers}),pulled:()=>pulled,cancelled:()=>cancelled};
};
const badSize=e=>e.status===413;

test("rejects a streamed body immediately at byte cap, without waiting for the rest",async()=>{
 const r=mk([encode('{"x":"'),encode("x".repeat(20)),encode('"}'),encode("ignored")],{"content-type":"application/json"});
 await assert.rejects(bodyJson(r.request,12),badSize);
 assert.equal(r.pulled(),2);
 assert.equal(r.cancelled(),true);
});
test("counts bytes even when UTF-8 text crosses chunk boundaries",async()=>{
 const full=encode('{"x":"é"}');
 const good=mk([full.subarray(0,7),full.subarray(7)],{"content-type":"application/json"});
 assert.deepEqual(await bodyJson(good.request,full.length),{x:"é"});
 const bad=mk([full],{"content-type":"application/json"});
 await assert.rejects(bodyJson(bad.request,full.length-1),badSize);
});
test("validated binary body size and declared oversized body are bounded",async()=>{
 const good=mk([new Uint8Array([0,1]),new Uint8Array([255])]);
 assert.deepEqual(await boundedBody(good.request,3),new Uint8Array([0,1,255]));
 const bad=mk([new Uint8Array([0])],{"content-length":"100"});
 await assert.rejects(boundedBody(bad.request,3),badSize);
 assert.equal(bad.pulled(),0);
});
test("public onboarding and early access reject oversized streams before database operations",async()=>{
 const DB={prepare(){assert.fail("must not touch database");}};
 const a=mk([encode("x".repeat(513)),encode("ignored")]);
 assert.equal((await link({request:a.request,env:{WEBSITE_AGENT_WORKSPACE_ENABLED:"true",DB}})).status,413);
 assert.equal(a.cancelled(),true);
 const b=mk([encode("x".repeat(2049)),encode("ignored")],{"content-type":"application/json"});
 assert.equal((await early({request:b.request,env:{WAITLIST_ENABLED:"true",RATE_LIMIT_SALT:"fixture",DB}})).status,413);
 assert.equal(b.cancelled(),true);
 const c=mk([encode("null")],{"content-type":"application/json"});
 assert.equal((await early({request:c.request,env:{WAITLIST_ENABLED:"true",RATE_LIMIT_SALT:"fixture",DB}})).status,400);
});
