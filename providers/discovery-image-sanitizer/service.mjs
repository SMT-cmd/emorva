import {inspect} from "./formats.mjs";

export const MAX_BYTES=4*1024*1024;
const MAX_INPUT_EDGE=4096;
const MAX_PIXELS=3_000_000;
const MAX_LONG_EDGE=640;
const TYPES=new Set(["image/jpeg","image/png","image/webp"]);
const HEADERS={"cache-control":"private, no-store","x-content-type-options":"nosniff"};
const reply=(status)=>new Response(null,{status,headers:HEADERS});

async function read(request){
 const declared=request.headers.get("content-length");
 if(declared!==null&&(!/^\d{1,8}$/.test(declared)||Number(declared)>MAX_BYTES))return null;
 if(!request.body)return null;
 const reader=request.body.getReader(),parts=[];
 let size=0;
 try{
  for(;;){
   const {done,value}=await reader.read();
   if(done)break;
   size+=value.byteLength;
   if(size>MAX_BYTES){await reader.cancel().catch(()=>{});return null;}
   parts.push(value);
  }
 }finally{reader.releaseLock();}
 const out=new Uint8Array(size);
 let offset=0;
 for(const part of parts){out.set(part,offset);offset+=part.byteLength;}
 return out;
}

function originalPoint(x,y,w,h,orientation){
 switch(orientation){
  case 2:return [w-1-x,y];
  case 3:return [w-1-x,h-1-y];
  case 4:return [x,h-1-y];
  case 5:return [y,x];
  case 6:return [y,h-1-x];
  case 7:return [w-1-y,h-1-x];
  case 8:return [w-1-y,x];
  default:return [x,y];
 }
}

export function orientAndResize({width,height,data},orientation){
 const rotates=orientation>=5;
 const ow=rotates?height:width,oh=rotates?width:height;
 const scale=Math.min(1,MAX_LONG_EDGE/Math.max(ow,oh));
 const w=Math.max(1,Math.round(ow*scale)),h=Math.max(1,Math.round(oh*scale));
 const pixels=new Uint8ClampedArray(w*h*4);
 // Bilinear sample on source coordinates, with premultiplied alpha to avoid
 // interpolating colors from invisible pixels. Rotation is sampled in place.
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const [sx,sy]=originalPoint((x+0.5)*ow/w-0.5,(y+0.5)*oh/h-0.5,width,height,orientation);
  const a=Math.min(width-1,Math.max(0,sx)),b=Math.min(height-1,Math.max(0,sy));
  const x0=Math.floor(a),y0=Math.floor(b),dx=a-x0,dy=b-y0;
  const top=(y0*width+x0)*4,right=x0<width-1?4:0,down=y0<height-1?width*4:0;
  const i=(y*w+x)*4;
  const p0=(1-dx)*(1-dy)*data[top+3],p1=dx*(1-dy)*data[top+right+3];
  const p2=(1-dx)*dy*data[top+down+3],p3=dx*dy*data[top+down+right+3];
  const alpha=p0+p1+p2+p3;
  pixels[i+3]=alpha;
  if(!alpha)continue;
  for(let c=0;c<3;c++)pixels[i+c]=(p0*data[top+c]+p1*data[top+right+c]+p2*data[top+down+c]+p3*data[top+down+right+c])/alpha;
 }
 return {width:w,height:h,data:pixels};
}

export function createSanitizer(loadCodecs){
 return async request=>{
  const url=new URL(request.url);
  // Defense in depth. This Worker has no public routes, cron triggers, or egress.
  if(url.origin!=="https://images.internal"||url.pathname!=="/v1/discover-photo"||url.search||request.method!=="POST")
   return reply(404);
  const type=request.headers.get("content-type");
  if(!TYPES.has(type)||request.headers.has("content-encoding"))return reply(422);
  let bytes,shape;
  try{
   bytes=await read(request);
   if(!bytes?.length)return reply(422);
   shape=inspect(bytes,type);
   if(!shape||shape.width>MAX_INPUT_EDGE||shape.height>MAX_INPUT_EDGE||shape.width*shape.height>MAX_PIXELS)return reply(422);
  }catch{return reply(422);}
  let codec,decode;
  try{
   codec=await loadCodecs();
   decode=await codec.decoder(type);
  }catch{return reply(503);}
  let image;
  try{image=await decode(bytes.buffer);}catch{return reply(422);}
  if(!image||image.width!==shape.width||image.height!==shape.height||image.data?.length!==shape.width*shape.height*4)return reply(422);
  try{
   const output=orientAndResize(image,shape.orientation);
   const clean=new Uint8Array(await codec.encode(output));
   if(!clean.length||clean.length>MAX_BYTES)return reply(503);
   // Byte output is produced by encoder from RGBA only; verify static container.
   const encoded=inspect(clean,"image/webp");
   if(!encoded||encoded.width!==output.width||encoded.height!==output.height||encoded.orientation!==1)return reply(503);
   return new Response(clean,{headers:{...HEADERS,"content-type":"image/webp"}});
  }catch{return reply(503);}
 };
}
