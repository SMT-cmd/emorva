import decodeJpeg,{init as initJpeg} from "@jsquash/jpeg/decode.js";
import decodePng,{init as initPng} from "@jsquash/png/decode.js";
import decodeWebp,{init as initWebp} from "@jsquash/webp/decode.js";
import webpEncoder from "@jsquash/webp/codec/enc/webp_enc.js";
import {defaultOptions} from "@jsquash/webp/meta.js";
import {initEmscriptenModule} from "@jsquash/webp/utils.js";

// Squoosh's codecs return RGBA via the browser's ImageData constructor.
// This value type shim is needed only in Workers/Node. It performs no I/O.
globalThis.ImageData??=class {
 constructor(data,width,height){this.data=data;this.width=width;this.height=height;}
};
const quiet={print(){},printErr(){}};
export function loadWasmCodecs({jpeg,png,webp,encoder}){
 const loaders={
  "image/jpeg":async()=>{
   await initJpeg(jpeg,quiet);
   return bytes=>decodeJpeg(bytes,{preserveOrientation:false});
  },
  "image/png":async()=>{await initPng(png);return decodePng;},
  "image/webp":async()=>{await initWebp(webp,quiet);return decodeWebp;},
 };
 const decoders=new Map();
 let initEncoder;
 return {
  decoder(type){
   if(!decoders.has(type))decoders.set(type,loaders[type]());
   return decoders.get(type);
  },
  async encode(image){
   initEncoder??=initEmscriptenModule(webpEncoder,encoder,quiet);
   const module=await initEncoder;
   const result=module.encode(image.data,image.width,image.height,{...defaultOptions,quality:78,method:0,thread_level:0});
   if(!result)throw new Error("Photo encoding failed");
   return result.buffer;
  },
 };
}
