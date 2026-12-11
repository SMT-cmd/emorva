import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import {onRequest} from "../functions/_middleware.js";

const robots=readFileSync(new URL("../public/robots.txt",import.meta.url),"utf8");
const call=(agent,path="/",method="GET")=>onRequest({
 request:new Request("https://emorva.test"+path,{method,headers:{"user-agent":agent}}),
 next:()=>new Response(method==="HEAD"?null:"normal"),
});

test("each named automated client is denied with a plain-language no-scraping warning",async()=>{
 const [group]=robots.split(/\n\n(?=User-agent: \*)/);
 const agents=[...group.matchAll(/^User-agent: (.+)$/gm)].map(m=>m[1]);
 assert.ok(agents.length>=10&&/Disallow: \//.test(group));
 for(const agent of agents){
  const result=await call("Mozilla/5.0 (compatible; "+agent+"/1.0)");
  assert.equal(result.status,403,agent);
  assert.match(await result.text(),/scraping.*mirroring.*\/terms#automated-use/);
  assert.match(result.headers.get("cache-control"),/no-store/);
 }
 const head=await call("GPTBot","/discover","HEAD");
 assert.equal(head.status,403);
 assert.equal(await head.text(),"");
});

test("ordinary visitors, approved search, Telegram and robots instructions still pass through",async()=>{
 for(const [agent,path,method] of [
  ["Mozilla/5.0","/app","GET"],["Googlebot","/discover","GET"],
  ["TelegramBot (like TwitterBot)","/","GET"],["not-GPTBot","/","GET"],
  ["GPTBot","/robots.txt","GET"],["fixture","/api/telegram/webhook","POST"],
 ]){
  assert.equal(await (await call(agent,path,method)).text(),"normal");
 }
 for(const path of ["/app","/api/","/a/","/sign-in/","/founder","/operations","/agents/apply"])assert.ok(robots.split("User-agent: *").at(-1).includes("Disallow: "+path));
});
