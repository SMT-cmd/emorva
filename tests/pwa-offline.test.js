import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";
import assert from "node:assert/strict";
import {test} from "node:test";

const base=new URL("../public/",import.meta.url);
const origin="https://emorva.example";
const PAGE="/app-offline/";
const offlineHTML=await readFile(new URL(PAGE.slice(1)+"index.html",base),"utf8");
const script=await readFile(new URL("emorva-sw.js",base),"utf8");
function harness({rejectNetwork=false,cached=true,assetsOK=true}={}){
  const handlers=new Map(),fetched=[],writes=[],deletes=[],reads=[];
  let claimed=false;
  const response=new Response(offlineHTML,{status:200,headers:{"content-type":"text/html"}});
  const entries=new Map();
  if(cached)entries.set(PAGE,response);
  runInNewContext(script,{
    self:{
      async skipWaiting(){},
      location:{origin},
      addEventListener(name,handler){handlers.set(name,handler);},
      clients:{async claim(){claimed=true;}},
    },
    caches:{
      async keys(){return ["other-app","emorva-offline-v1","emorva-offline-v2","emorva-offline-v3"];},
      async delete(key){deletes.push(key);},
      async open(){return {
        async put(path,res){writes.push(path);entries.set(path,res);},
        async match(path){reads.push(path);return entries.get(path);},
      };},
    },
    async fetch(input,options){
      fetched.push([input,options]);
      if(input===PAGE)return assetsOK?response:new Response("No page",{status:404});
      if(rejectNetwork)throw new Error("Network lost");
      return new Response("Uncached live response");
    },
    Response,URL,
  });
  function life(name){
    let promise;
    handlers.get(name)({waitUntil(value){promise=value;}});
    return promise;
  }
  function request(path,{method="GET",mode="navigate"}={}){
    let promise;
    handlers.get("fetch")({request:{url:new URL(path,origin).href,method,mode},respondWith(value){promise=value;}});
    return promise;
  }
  return {life,request,writes,deletes,reads,fetched,claimed:()=>claimed};
}

test("Emorva manifest installs the member app with separate maskable icon",async()=>{
  const manifest=JSON.parse(await readFile(new URL("app.webmanifest",base),"utf8"));
  assert.equal(manifest.start_url,"/app");
  assert.equal(manifest.display,"standalone");
  for(const {src,sizes} of manifest.icons){
    const file=await readFile(new URL(src.slice(1),base));
    const [width,height]=sizes.split("x").map(Number);
    assert.equal(file.readUInt32BE(16),width);
    assert.equal(file.readUInt32BE(20),height);
  }
  assert.ok(manifest.icons.some(icon=>icon.purpose==="maskable"));
});

test("offline install fetches and stores only its static page without credentials",async()=>{
  const sw=harness({cached:false});
  await sw.life("install");
  assert.deepEqual(sw.writes,[PAGE]);
  assert.equal(sw.fetched[0][0],PAGE);
  assert.equal(sw.fetched[0][1].credentials,"omit");
  assert.equal(sw.fetched[0][1].redirect,"error");
  assert.equal(sw.fetched[0][1].cache,"no-store");
  await sw.life("activate");
  assert.deepEqual(sw.deletes,["emorva-offline-v1","emorva-offline-v2"]);
  assert.equal(sw.claimed(),true);
  await assert.rejects(harness({assetsOK:false}).life("install"),/Offline page unavailable/);
});

test("offline fallback handles only neutral landing or member shell navigation",async()=>{
  const sw=harness({rejectNetwork:true});
  for(const path of ["/","/app","/app/?intent=fwb"]){
    const response=await sw.request(path);
    assert.match(await response.clone().text(),/You’re offline/);
  }
  for(const path of ["/api/me","/api/private-profile","/api/wallet","/api/email-signin","/sign-in/email","/sign-in/telegram","/founder","/app/desk","/private/file","https://example.net/app"]){
    assert.equal(sw.request(path),undefined,path);
  }
  assert.equal(sw.request("/app",{method:"POST"}),undefined);
  assert.equal(sw.request("/app",{mode:"cors"}),undefined);
  assert.equal(sw.reads.length,3);
  assert.deepEqual(sw.writes,[]);
});

test("online navigation response and missing offline asset never get written",async()=>{
  const sw=harness();
  assert.equal(await (await sw.request("/app")).text(),"Uncached live response");
  assert.deepEqual(sw.writes,[]);
  assert.deepEqual(sw.reads,[]);
  assert.equal((await harness({cached:false,rejectNetwork:true}).request("/app")).type,"error");
});

test("the branded offline page is self-contained and permits only its fixed inline stylesheet",async()=>{
  const {createHash}=await import("node:crypto");
  const style=offlineHTML.match(/<style>([\s\S]*?)<\/style>/)?.[1];
  assert.ok(style);
  const headers=await readFile(new URL("_headers",base),"utf8");
  const block=headers.split("\n/app-offline/\n")[1]?.split(/\n\//)[0]||"";
  const hash=createHash("sha256").update(style).digest("base64");
  assert.ok(block.includes("style-src 'sha256-"+hash+"';"));
  assert.ok(!block.includes("'unsafe-inline'"));
  assert.equal((offlineHTML.match(/<(?:script|link)\b/g)||[]).length,0);
  assert.deepEqual([...offlineHTML.matchAll(/src="([^"]+)"/g)].map(match=>match[1].slice(0,22)),["data:image/png;base64,"]);
  assert.match(offlineHTML,/<a href="\/app">/);
});
