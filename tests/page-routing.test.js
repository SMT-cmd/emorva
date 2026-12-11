import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {test} from "node:test";
import {onRequest} from "../functions/_middleware.js";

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
 for(const path of [...known,"/index","/index.html","/app-offline","/app-offline/index","/app-offline/index.html"]){
  for(const url of new Set([path,path==="/"?path:path+"/",path+"?source=navigation"])){
   const response=html();
   assert.equal(await call(url,response),response,url);
  }
 }
});

test("404 correction leaves API, onboarding, methods, non-HTML and existing redirects/errors alone",async()=>{
 for(const path of ["/api","/api/me","/api/telegram/webhook","/a","/a/Abc123"]){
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
