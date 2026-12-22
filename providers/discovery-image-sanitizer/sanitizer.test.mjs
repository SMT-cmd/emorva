import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import test from "node:test";
import encodeJpeg,{init as initJpeg} from "@jsquash/jpeg/encode.js";
import encodePng,{init as initPng} from "@jsquash/png/encode.js";
import {loadWasmCodecs} from "./codecs.mjs";
import {inspect} from "./formats.mjs";
import {createSanitizer,MAX_BYTES} from "./service.mjs";

const wasm=async name=>WebAssembly.compile(await readFile(new URL("./node_modules/@jsquash/"+name,import.meta.url)));
const codecs=loadWasmCodecs({
 jpeg:await wasm("jpeg/codec/dec/mozjpeg_dec.wasm"),
 png:await wasm("png/codec/pkg/squoosh_png_bg.wasm"),
 webp:await wasm("webp/codec/dec/webp_dec.wasm"),
 encoder:await wasm("webp/codec/enc/webp_enc.wasm"),
});
const sanitize=createSanitizer(()=>codecs);
await initJpeg(await wasm("jpeg/codec/enc/mozjpeg_enc.wasm"),{print(){},printErr(){}});
await initPng(await wasm("png/codec/pkg/squoosh_png_bg.wasm"));

function blocks(width=96,height=40){
 const data=new Uint8ClampedArray(width*height*4);
 for(let p=0;p<data.length;p+=4){
  const x=p/4%width;
  data.set(x<width/2?[240,20,20,255]:[20,20,240,255],p);
 }
 return {data,width,height};
}

const jpeg=Buffer.from(await encodeJpeg(blocks(),{quality:90}));
const png=Buffer.from(await encodePng(blocks()));
const webp=Buffer.from(await codecs.encode(blocks()));
const request=(type,body,opts={})=>new Request(opts.url||"https://images.internal/v1/discover-photo",{
 method:opts.method||"POST",headers:{"content-type":type,...opts.headers},...(body?{body,duplex:"half"}:{})
});
function exif(orientation){
 return Buffer.from([73,73,42,0,8,0,0,0,1,0,18,1,3,0,1,0,0,0,orientation,0,0,0,0,0,0,0]);
}
function jpegSeg(marker,payload){
 const head=Buffer.from([0xff,marker,0,0]);
 head.writeUInt16BE(payload.length+2,2);
 return Buffer.concat([head,payload]);
}
function jpegTag(bytes,segment){
 return Buffer.concat([bytes.subarray(0,2),segment,bytes.subarray(2)]);
}
function pngChunk(tag,data){
 const b=Buffer.alloc(12+data.length);
 b.writeUInt32BE(data.length);b.write(tag,4);data.copy(b,8);
 let crc=0xffffffff;
 for(const byte of b.subarray(4,b.length-4)){
  crc^=byte;
  for(let k=0;k<8;k++)crc=(crc>>>1)^(0xedb88320&-(crc&1));
 }
 b.writeUInt32BE((crc^0xffffffff)>>>0,b.length-4);
 return b;
}
function pngExtra(bytes,chunk){
 return Buffer.concat([bytes.subarray(0,33),chunk,bytes.subarray(33)]);
}
const rect=metadata=>[metadata.width,metadata.height];
async function output(response){
 assert.equal(response.status,200);
 assert.equal(response.headers.get("content-type"),"image/webp");
 assert.equal(response.headers.get("cache-control"),"private, no-store");
 const bytes=Buffer.from(await response.arrayBuffer());
 assert.notEqual(bytes.indexOf("WEBP"),-1);
 for(const tag of ["EXIF","ICCP","XMP ","ANIM","PRIVATE-SYNTHETIC"])assert.equal(bytes.indexOf(tag),-1,tag);
 return bytes;
}

test("real JPEG, PNG and WebP become bounded static WebP from pixels only",async()=>{
 for(const [type,bytes] of [["image/jpeg",jpeg],["image/png",png],["image/webp",webp]]){
  const clean=await output(await sanitize(request(type,bytes)));
  assert.deepEqual(rect(inspect(clean,"image/webp")),[96,40]);
 }
 const big=Buffer.from(await encodeJpeg(blocks(750,375),{quality:90}));
 assert.deepEqual(rect(inspect(await output(await sanitize(request("image/jpeg",big))),"image/webp")),[640,320]);
});

test("JPEG EXIF and PNG eXIf orientation are applied before metadata is discarded",async()=>{
 const tagged=jpegTag(jpeg,jpegSeg(0xe1,Buffer.concat([Buffer.from("Exif\0\0"),exif(6),Buffer.from("PRIVATE-SYNTHETIC")])));
 for(const [type,bytes] of [["image/jpeg",tagged],["image/png",pngExtra(png,pngChunk("eXIf",exif(6)))]]){
  assert.equal(inspect(bytes,type).orientation,6);
  const clean=await output(await sanitize(request(type,bytes)));
  assert.deepEqual(rect(inspect(clean,"image/webp")),[40,96]);
  const decode=await codecs.decoder("image/webp");
  const {data,width}=await decode(Uint8Array.from(clean).buffer);
  assert.ok(data[4*(3*width+4)]>200); // red originally at left, now at top
  assert.ok(data[4*(90*width+4)+2]>200); // blue originally at right, now at bottom
 }
});

test("fails closed for routes, fake and animated images, pixel and streaming limits, and codec initialization errors",async()=>{
 const evil="https://not-the-binding.example/v1/discover-photo";
 assert.equal((await sanitize(request("image/jpeg",jpeg,{url:evil}))).status,404);
 assert.equal((await sanitize(request("image/jpeg",null,{method:"GET"}))).status,404);
 assert.equal((await sanitize(request("image/webp",jpeg))).status,422);
 assert.equal((await sanitize(request("image/png",png.subarray(0,png.length-3)))).status,422);
 assert.equal((await sanitize(request("image/png",pngExtra(png,pngChunk("acTL",Buffer.alloc(8)))))).status,422);
 assert.equal((await sanitize(request("image/jpeg",Buffer.concat([jpeg,jpeg])))).status,422);
 const huge=Buffer.from(png);
 huge.writeUInt32BE(6000,16);
 huge.writeUInt32BE(6000,20);
 let loadCount=0;
 const noDecode=createSanitizer(()=>{loadCount++;throw Error("Unit fixture");});
 assert.equal((await noDecode(request("image/png",huge))).status,422);
 const oversize=new ReadableStream({start(c){c.enqueue(new Uint8Array(MAX_BYTES+1));c.close();}});
 assert.equal((await noDecode(request("image/png",oversize))).status,422);
 assert.equal(loadCount,0);
 assert.equal((await noDecode(request("image/png",png))).status,503);
 assert.equal(loadCount,1);
});
