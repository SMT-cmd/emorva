import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {test} from "node:test";
import {onRequest} from "../functions/_middleware.js";
import {onRequestGet as buildWaveReturn,onRequestHead as buildWaveHead} from "../functions/intro-payment-return.js";

const base="https://emorva.example";
const shell="<main>We couldn’t find this page.</main>";
const csp="default-src 'self'; frame-ancestors 'none'";
const html=()=>new Response(shell,{headers:{"content-type":"text/html; charset=utf-8","content-security-policy":csp}});
const call=(url,response,method="GET")=>onRequest({request:new Request(base+url,{method}),next:()=>response});

test("real unknown page GET and HEAD return 404 while retaining branded HTML and protected headers",async()=>{
 const response=await call("/mistyped-link?view=home",html());
 assert.equal(response.status,404);
 assert.equal(response.headers.get("content-security-policy"),csp);
 assert.equal(response.headers.get("cache-control"),"private, no-store");
 assert.equal(response.headers.get("content-type"),"text/html; charset=utf-8");
 assert.equal(await response.text(),shell);
 const head=await call("/app/old-page/",html(),"HEAD");
 assert.equal(head.status,404);
 assert.equal(await head.text(),"");
});

test("all frontend routes, trailing-slash aliases, and known root/offline files keep existing responses",async()=>{
 // Derive the declarations from both frontends so a new route cannot
 // silently start returning a branded 404 while its component still renders.
 const app=await readFile(new URL("../src/App.tsx",import.meta.url),"utf8");
 const site=await readFile(new URL("../src/Site.tsx",import.meta.url),"utf8");
 const paths=site.match(/const paths:Record<Route,string>=\{([^}]+)\}/)[1];
 const known=[
  ...[...app.matchAll(/path==="(\/[^"]*)"/g)].map(x=>x[1]),
  ...[...paths.matchAll(/:"(\/[^"]*)"/g)].map(x=>x[1]),
 ];
 assert.ok(known.length>=17);
 for(const path of [...known,"/website","/index","/index.html","/app-offline","/app-offline/index","/app-offline/index.html"]){
  for(const url of new Set([path,path==="/"?path:path+"/",path+"?source=navigation"])){
   const response=html();
   assert.equal(await call(url,response),response,url);
  }
 }
});

test("404 correction leaves API, onboarding, methods, non-HTML and existing redirects/errors alone",async()=>{
 for(const path of ["/api","/api/me","/a","/a/Abc123"]){
  assert.equal((await call(path,html())).status,200,path);
 }
 const response=html();
 assert.equal(await call("/any-page",response,"POST"),response);
 const asset=new Response("only text",{headers:{"content-type":"text/plain"}});
 assert.equal(await call("/assets/theme.css",asset),asset);
 for(const status of [302,401,403,404,500]){
  const passed=new Response(null,{status,headers:{"content-type":"text/html"}});
  assert.equal(await call("/any-page",passed),passed);
 }
});

test("known documents reject unsupported methods with real branded 405 and Allow",async()=>{
 for(const path of ["/app","/app/credits/","/founder","/operations","/sign-in/email"]){
  const result=await onRequest({request:new Request(base+path,{method:"PUT"}),next:()=>assert.fail("unsupported document method reached downstream")});
  assert.equal(result.status,405);
  assert.equal(result.headers.get("Allow"),"GET, HEAD");
  assert.match(result.headers.get("content-type"),/^text\/html/);
  assert.match(result.headers.get("cache-control"),/no-store/);
  assert.match(await result.text(),/405.*Method not allowed.*Back to app/s);
 }
});

test("405 API responses remain JSON except the plain-text Telegram webhook",async()=>{
 for(const [path,method,allow] of [["/api/search","GET","POST"],["/api/early-access","GET","POST"],["/api/credits/","PATCH","GET, HEAD, POST"],["/api/availability","PUT","GET, HEAD, POST, DELETE"],["/api/operations-access","POST","GET, HEAD"]]){
  const result=await onRequest({request:new Request(base+path,{method}),next:()=>assert.fail("unsupported method reached API handler")});
  assert.equal(result.status,405,path);
  assert.equal(result.headers.get("Allow"),allow,path);
  assert.match(result.headers.get("content-type"),/^application\/json/);
  assert.equal((await result.json()).error,"Method not allowed.");
 }
 const webhook=await call("/api/telegram/webhook",html());
 assert.equal(webhook.status,405);
 assert.equal(webhook.headers.get("Allow"),"POST");
 assert.equal(await webhook.text(),"Method not allowed");
 const head=await call("/api/search",html(),"HEAD");
 assert.equal(head.status,405);
 assert.equal(await head.text(),"");
});

test("allowed methods, provider setup concealment and pre-existing API errors pass through untouched",async()=>{
 for(const [path,method] of [["/api/telegram/webhook","POST"],["/api/search","POST"],["/api/credits","GET"],["/api/credits","POST"],["/api/availability","DELETE"],["/api/health","HEAD"],["/api/telegram/setup","POST"],["/a/synthetic","GET"]]){
  const upstream=Response.json({fixture:true},{status:403,headers:{"cache-control":"private, no-store"}});
  assert.equal(await call(path,upstream,method),upstream,path);
 }
 for(const status of [400,401,403,404,405,408,409,423,429,500,503,504]){
  const upstream=Response.json({error:"synthetic"},{status,headers:{"Allow":"GET","Retry-After":"30"}});
  assert.equal(await call("/api/credits",upstream),upstream);
 }
});
test("Crown, shared entry pages and genuine missing links preserve their status",async()=>{
 for(const path of ["/crown","/crown?manage=1","/vote/demo/example"]){
  assert.equal((await call(path,html())).status,200);
 }
 assert.equal((await call("/vote/demo/missing",new Response("Missing",{status:404}))).status,404);
});

test("Build Wave browser return ignores untrusted redirect and payment state parameters",async()=>{
 const url="/intro-payment-return?next=https://untrusted.invalid&paid=true";
 for(const [method,route] of [["GET",buildWaveReturn],["HEAD",buildWaveHead]]){
  const req=new Request(base+url,{method});
  const result=await onRequest({request:req,next:()=>route({request:req})});
  assert.equal(result.status,303);
  assert.equal(result.headers.get("location"),"/app?view=requests");
  assert.match(result.headers.get("cache-control"),/no-store/);
  assert.equal(await result.text(),"");
 }
 assert.equal((await call(url,html(),"POST")).status,405);
 for(const callback of ["/api/intro-build-wave","/api/intro-build-wave-events"])
  assert.equal((await call(callback,html(),"GET")).status,405);
});
