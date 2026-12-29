import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync,readdirSync} from "node:fs";
test("remote brand fonts never enter the application's required CSS preload",()=>{
 const source=new URL("../src/",import.meta.url);
 const css=readdirSync(source,{recursive:true}).filter(path=>typeof path==="string"&&path.endsWith(".css"));
 for(const path of css){
  const text=readFileSync(new URL(path,source),"utf8");
  assert.doesNotMatch(text,/@import\s+(?:url\(\s*)?['"]?(?:https?:)?\/\//i,path);
 }
 const html=readFileSync(new URL("../index.html",import.meta.url),"utf8");
 assert.match(html,/<link\s+media="print"\s+id="brand-font"[^>]*fonts\.googleapis\.com[^>]*rel="stylesheet"/);
});
