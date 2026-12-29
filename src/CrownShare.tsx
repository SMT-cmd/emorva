import {useState} from "react";
import {FRAME_SRC,FRAME_WIDTH,FRAME_HEIGHT,PHOTO_RECT,coverRect,type PortraitFocus} from "../shared/crown-portrait";

async function decode(src:string){
 const image=new Image();
 image.src=src;
 await image.decode();
 return image;
}
// Only called for a published entry. We composite locally from the existing
// approved photo URL and the same frame/crop as the gallery and voting page.
export default function CrownShare({src,url,name,focus,votes,votingOpen}:{
 src:string;url:string;name:string;focus?:PortraitFocus;votes:number;votingOpen:boolean;
}){
 const [working,set]=useState(false),[error,fail]=useState(false);
 async function save(){
  if(working)return;
  set(true);fail(false);
  try{
   const [photo,frame]=await Promise.all([decode(src),decode(FRAME_SRC)]);
   const canvas=document.createElement("canvas");
   canvas.width=1080;canvas.height=1350;
   const ctx=canvas.getContext("2d");
   if(!ctx)throw Error("Canvas unavailable");
   ctx.fillStyle="#321426";ctx.fillRect(0,0,1080,1350);
   const left=108,top=20,scale=.8;
   ctx.save();ctx.translate(left,top);ctx.scale(scale,scale);
   ctx.fillStyle="#391226";ctx.fillRect(0,0,FRAME_WIDTH,FRAME_HEIGHT);
   const r=coverRect(photo.naturalWidth,photo.naturalHeight,focus);
   ctx.save();ctx.beginPath();ctx.rect(PHOTO_RECT.x,PHOTO_RECT.y,PHOTO_RECT.width,PHOTO_RECT.height);ctx.clip();
   ctx.drawImage(photo,r.x,r.y,r.width,r.height);
   ctx.restore();
   ctx.drawImage(frame,0,0,FRAME_WIDTH,FRAME_HEIGHT);
   ctx.restore();
   ctx.textAlign="center";ctx.fillStyle="#f2d7a1";ctx.font="600 27px sans-serif";
   ctx.fillText("EMORVA CROWN",540,1140,940);
   ctx.fillStyle="#fff8ee";ctx.font="48px Georgia,serif";ctx.fillText(name,540,1197,960);
   ctx.font="26px sans-serif";ctx.fillText(votes.toLocaleString("en-NG")+(votes===1?" vote":" votes")+"  ·  "+(votingOpen?"Vote for me":"View my entry"),540,1238,960);
   ctx.fillStyle="#f2d7a1";ctx.font="24px sans-serif";ctx.fillText(url.split("://").pop()!,540,1304,988);
   const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,"image/jpeg",.93));
   if(!blob)throw Error("Export unavailable");
   const link=document.createElement("a");
   link.href=URL.createObjectURL(blob);link.download="Emorva-Crown.jpg";link.click();
   setTimeout(()=>URL.revokeObjectURL(link.href),30000);
  }catch{fail(true)}finally{set(false)}
 }
 return <div><button type="button" className="cr-text" disabled={working} onClick={save}>{working?"Preparing flyer…":"Download contest flyer"}</button>
 {error&&<p role="alert">The flyer couldn’t be saved. Share the link above or retry.</p>}</div>;
}
