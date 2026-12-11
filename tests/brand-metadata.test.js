import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const read=path=>readFileSync(new URL("../"+path,import.meta.url));
test("the initial HTML points signup and referral shares to the production logo card",()=>{
 const html=read("index.html").toString();
 const image="https://emorva.afrinethub.com.ng/assets/emorva-social-v1.jpg";
 for(const meta of ['property="og:image"','name="twitter:image"'])assert.ok(html.includes(meta+' content="'+image+'"'));
 assert.match(html,/og:image:width" content="1200"/);
 assert.match(html,/og:image:height" content="630"/);
 assert.equal(read("public/assets/emorva-social-v1.jpg").readUInt16BE(0),0xffd8);
 for(const [p,size] of [["favicon-32.png",32],["apple-touch-icon.png",180]]){
  assert.ok(html.includes("/icons/"+p));
  const png=read("public/icons/"+p);
  assert.equal(png.readUInt32BE(16),size);
  assert.equal(png.readUInt32BE(20),size);
 }
 assert.match(html,/href="\/favicon.ico"/);
 assert.equal(read("public/favicon.ico").readUInt16LE(4),3);
 assert.ok(JSON.parse(read("public/app.webmanifest")).icons.some(i=>i.purpose==="maskable"));
});
