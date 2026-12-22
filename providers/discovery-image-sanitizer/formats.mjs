const textAt=(bytes,i,n=4)=>String.fromCharCode(...bytes.subarray(i,i+n));
const tiffPrefix=[69,120,105,102,0,0];
const isPrefix=(bytes,start,signature)=>signature.every((value,i)=>bytes[start+i]===value);
const pngSignature=[137,80,78,71,13,10,26,10];
const jpegSof=new Set([0xc0,0xc1,0xc2]);

// Read only the short Orientation field in IFD0; do not parse/copy other metadata.
function exifOrientation(bytes){
 let start=isPrefix(bytes,0,tiffPrefix)?6:0;
 if(bytes.length<start+8)return null;
 const endian=textAt(bytes,start,2),little=endian==="II";
 if(!little&&endian!=="MM")return null;
 const dv=new DataView(bytes.buffer,bytes.byteOffset+start,bytes.byteLength-start);
 if(dv.getUint16(2,little)!==42)return null;
 const offset=dv.getUint32(4,little);
 if(offset<8||offset+2>dv.byteLength)return null;
 const count=dv.getUint16(offset,little);
 if(count>256||offset+2+count*12+4>dv.byteLength)return null;
 let orientation=0;
 for(let i=0;i<count;i++){
  const entry=offset+2+i*12;
  if(dv.getUint16(entry,little)!==0x112)continue;
  if(orientation||dv.getUint16(entry+2,little)!==3||dv.getUint32(entry+4,little)!==1)return null;
  orientation=dv.getUint16(entry+8,little);
  if(orientation<1||orientation>8)return null;
 }
 return orientation||1;
}

function inspectJpeg(bytes,view){
 if(!isPrefix(bytes,0,[0xff,0xd8])||!isPrefix(bytes,bytes.length-2,[0xff,0xd9]))return null;
 let width=0,height=0,orientation=0;
 let scan=false,scans=0;
 for(let pos=2;pos<bytes.length;){
  if(scan){
   // Skip stuffed bytes and restart markers inside entropy-coded scan data.
   while(pos<bytes.length&&bytes[pos]!==0xff)pos++;
   if(pos>=bytes.length)return null;
  }else if(bytes[pos]!==0xff)return null;
  const wasScan=scan;
  while(bytes[pos]===0xff)pos++;
  const marker=bytes[pos++];
  if(wasScan&&(marker===0||marker>=0xd0&&marker<=0xd7))continue;
  scan=false;
  if(marker===0xd9)return pos===bytes.length&&width&&scans?{width,height,orientation:orientation||1}:null;
  if(marker<0xc0||marker===0xd8||marker>=0xd0&&marker<=0xd7||marker===0xdc||pos+2>bytes.length)return null; // No DNL or concatenated pictures.
  const length=view.getUint16(pos),begin=pos+2,end=pos+length;
  if(length<2||end>bytes.length)return null;
  if(jpegSof.has(marker)){
   if(width||length<11||bytes[begin]!==8||![1,3].includes(bytes[begin+5])||length!==8+bytes[begin+5]*3)return null;
   height=view.getUint16(begin+1);width=view.getUint16(begin+3);
   if(!width||!height)return null;
  }else if([0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker))return null;
  if(marker===0xe1&&isPrefix(bytes,begin,tiffPrefix)&&end-begin>=6){
   if(orientation)return null;
   orientation=exifOrientation(bytes.subarray(begin,end));
   if(!orientation)return null;
  }
  if(marker===0xe2&&end-begin>=4&&textAt(bytes,begin)==="MPF\0")return null;
  if(marker===0xda){
   if(!width||++scans>16)return null;
   scan=true;
  }
  pos=end;
 }
 return null;
}

function inspectPng(bytes,view){
 if(!isPrefix(bytes,0,pngSignature)||bytes.length<45)return null;
 let width=0,height=0,orientation=0,hasData=false,chunkCount=0;
 for(let pos=8;pos<bytes.length;){
  if(pos+12>bytes.length||++chunkCount>4096)return null;
  const length=view.getUint32(pos),tag=textAt(bytes,pos+4),start=pos+8,end=start+length;
  if(end+4>bytes.length)return null;
  if(tag==="IHDR"){
   if(pos!==8||length!==13)return null;
   width=view.getUint32(start);height=view.getUint32(start+4);
   if(!width||!height)return null;
  }else if(!width||["acTL","fcTL","fdAT"].includes(tag))return null;
  if(tag==="IDAT")hasData=true;
  if(tag==="eXIf"){
   if(orientation)return null;
   orientation=exifOrientation(bytes.subarray(start,end));
   if(!orientation)return null;
  }
  if(tag==="IEND")return length===0&&end+4===bytes.length&&hasData?{width,height,orientation:orientation||1}:null;
  pos=end+4;
 }
 return null;
}

function inspectWebP(bytes,view){
 if(bytes.length<20||textAt(bytes,0)!=="RIFF"||textAt(bytes,8)!=="WEBP"||view.getUint32(4,true)!==bytes.length-8)return null;
 let width=0,height=0,cw=0,ch=0,orientation=0,flags=0,icc=false,xmp=false,alpha=false;
 const read24=pos=>bytes[pos]+256*bytes[pos+1]+65536*bytes[pos+2];
 for(let pos=12;pos<bytes.length;){
  if(pos+8>bytes.length)return null;
  const tag=textAt(bytes,pos),length=view.getUint32(pos+4,true),start=pos+8,end=start+length;
  if(!length||end+(length%2)>bytes.length||(length%2&&bytes[end]!==0))return null;
  if(tag==="VP8X"){
   if(pos!==12||length!==10||(bytes[start]&0xc3)!==0||read24(start+1)!==0)return null; // Includes animation and reserved flags.
   flags=bytes[start];cw=1+read24(start+4);ch=1+read24(start+7);
  }else if(tag==="VP8 "){
   if(width||length<10||(bytes[start]&1)!==0||!isPrefix(bytes,start+3,[0x9d,0x01,0x2a]))return null;
   width=view.getUint16(start+6,true)&0x3fff;height=view.getUint16(start+8,true)&0x3fff;
  }else if(tag==="VP8L"){
   if(width||length<5||bytes[start]!==47||alpha)return null;
   const packed=view.getUint32(start+1,true);
   if(packed>>>29)return null;
   width=(packed&0x3fff)+1;height=((packed>>>14)&0x3fff)+1;
  }else if(tag==="ALPH"){
   if(!cw||width||alpha||!(flags&0x10))return null;
   alpha=true;
  }else if(tag==="EXIF"){
   if(!cw||!width||!(flags&0x08)||orientation)return null;
   orientation=exifOrientation(bytes.subarray(start,end));
   if(!orientation)return null;
  }else if(tag==="ICCP"){
   if(!cw||width||!(flags&0x20)||icc)return null;
   icc=true;
  }else if(tag==="XMP "){
   if(!cw||!width||!(flags&0x04)||xmp)return null;
   xmp=true;
  }else return null;
  pos=end+length%2;
 }
 return width&&height&&(!cw||cw===width&&ch===height)&&Boolean(orientation)===Boolean(flags&0x08)?{width,height,orientation:orientation||1}:null;
}

export function inspect(bytes,type){
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 if(type==="image/jpeg")return inspectJpeg(bytes,view);
 if(type==="image/png")return inspectPng(bytes,view);
 if(type==="image/webp")return inspectWebP(bytes,view);
 return null;
}
