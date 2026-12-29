import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {binding} from "./helpers/d1-sqlite.js";
import {coverRect,PHOTO_RECT,FRAME_WIDTH,FRAME_HEIGHT,positionCss} from "../shared/crown-portrait.ts";
import {submitEntry,moderate} from "../functions/_lib/crown-entries.js";
import {changePosition,withPortraitPositions,validateFocus} from "../functions/_lib/crown-portrait-position.js";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
test("uniform cover aligns portrait, landscape, square and extreme photographs without gaps or distortion",()=>{
 for(const [w,h] of [[1080,1350],[900,900],[1200,600],[500,1800],[3000,400]]){
  for(const focus of [{x:0,y:0},{x:100,y:100},{x:50,y:30}]){
   const r=coverRect(w,h,focus);
   assert.ok(Math.abs(r.width/r.height-w/h)<1e-9);
   assert.ok(r.x<=PHOTO_RECT.x+1e-7&&r.y<=PHOTO_RECT.y+1e-7);
   assert.ok(r.x+r.width>=PHOTO_RECT.x+PHOTO_RECT.width-1e-7&&r.y+r.height>=PHOTO_RECT.y+PHOTO_RECT.height-1e-7);
  }
 }
 assert.equal(FRAME_WIDTH/FRAME_HEIGHT,4/5);
 assert.equal(positionCss(undefined),"50% 30%");
 const css=read("public/assets/crown-portrait.css").split(".crown-photo-window {")[1].split("}")[0];
 for(const [prop,n,denom] of [["left",PHOTO_RECT.x,FRAME_WIDTH],["top",PHOTO_RECT.y,FRAME_HEIGHT],["width",PHOTO_RECT.width,FRAME_WIDTH],["height",PHOTO_RECT.height,FRAME_HEIGHT]])assert.ok(Math.abs(Number(css.match(new RegExp(prop+":([\\d.]+)%"))[1])-n/denom*100)<1e-6);
});
test("crop metadata is separate, public entries only, owner-controlled, and cleaned with the original",async t=>{
 const sql=new DatabaseSync(":memory:");t.after(()=>sql.close());
 for(const f of ["database/crown-preview.sql","database/staged/crown-portrait-positions.sql","database/staged/crown-portrait-positions-live.sql"])sql.exec(read(f));
 sql.exec("INSERT INTO crown_rounds VALUES('winter',1,4000000000000,1)");
 const bytes=Buffer.alloc(256,0x42);bytes[0]=255;bytes[1]=216;bytes[254]=255;bytes[255]=217;
 const input={name:"Mira",consent:true,photo:"data:image/jpeg;base64,"+bytes.toString("base64"),focus:{x:25,y:70}};
 const db=binding(sql);
 const slug=await submitEntry(db,"winter",{id:"owner"},input,10);
 assert.deepEqual([...sql.prepare("SELECT jpeg FROM crown_photos").get().jpeg],[...bytes]);
 const publicEntries=()=>withPortraitPositions(db,sql.prepare("SELECT slug,display_name,photo_key,votes FROM crown_results").all());
 assert.equal((await publicEntries()).length,0);
 await assert.rejects(changePosition(db,{round:"winter",slug,memberId:"owner",focus:{x:80,y:40}}));
 await moderate(db,"winter",slug,"approve","founder",12);
 assert.deepEqual((await publicEntries())[0].focus,{x:25,y:70});
 await assert.rejects(changePosition(db,{round:"winter",slug,memberId:"stranger",focus:{x:80,y:40}}));
 await changePosition(db,{round:"winter",slug,memberId:"owner",focus:{x:80,y:40}});
 assert.deepEqual((await publicEntries())[0].focus,{x:80,y:40});
 assert.deepEqual([...sql.prepare("SELECT jpeg FROM crown_photos").get().jpeg],[...bytes]);
 assert.throws(()=>validateFocus({x:101,y:50}));
 assert.throws(()=>validateFocus({x:"1",y:50}));
 await moderate(db,"winter",slug,"withdraw","owner",15);
 assert.equal((await publicEntries()).length,0);
 assert.equal(sql.prepare("SELECT count(*) n FROM crown_portrait_positions").get().n,0);
});
test("frame asset is a 4:5 RGBA PNG and existing public metadata remains the approved source",()=>{
 const frame=readFileSync(new URL("../public/assets/crown-portrait-frame.png",import.meta.url));
 assert.equal(frame.readUInt32BE(16),1080);assert.equal(frame.readUInt32BE(20),1350);assert.equal(frame[25],6);
 const page=read("functions/vote/[round]/[slug].js");
 assert.match(page,/crown-portrait crown-portrait-large/);
 assert.match(page,/<meta property="og:image" content="\$\{photo\}">/);
 assert.match(page,/if \(!entry \|\|/);
});
