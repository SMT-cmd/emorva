// The frame is a 1080 × 1350 PNG. Its measured alpha opening is inset
// slightly more than this rectangle; a few pixels of underlap prevent seams.
export type PortraitFocus = {x:number;y:number};
export const FRAME_SRC="/assets/crown-portrait-frame.png";
export const FRAME_WIDTH=1080,FRAME_HEIGHT=1350;
export const PHOTO_RECT={x:50,y:62,width:980,height:1198} as const;
export const DEFAULT_FOCUS:PortraitFocus={x:50,y:30};
export function portraitFocus(value?:Partial<PortraitFocus>|null):PortraitFocus {
 const part=(v:unknown,fallback:number)=>typeof v==="number"&&Number.isFinite(v)?Math.max(0,Math.min(100,v)):fallback;
 return {x:part(value?.x,DEFAULT_FOCUS.x),y:part(value?.y,DEFAULT_FOCUS.y)};
}
export function positionCss(value?:PortraitFocus|null):string{
 const {x,y}=portraitFocus(value);return x+"% "+y+"%";
}
// Mirrors object-fit:cover and object-position. A single uniform scale maintains anatomy.
export function coverRect(w:number,h:number,focus?:PortraitFocus|null){
 if(!(w>0&&h>0))throw Error("Portrait dimensions unavailable.");
 const {width,height,x,y}=PHOTO_RECT, f=portraitFocus(focus);
 const scale=Math.max(width/w,height/h);
 return {x:x+(width-w*scale)*f.x/100,y:y+(height-h*scale)*f.y/100,width:w*scale,height:h*scale};
}
