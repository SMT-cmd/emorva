import {useState} from "react";
import {DEFAULT_FOCUS, FRAME_SRC, positionCss, portraitFocus, type PortraitFocus} from "../shared/crown-portrait";
export function CrownPortrait({src,alt,focus,large=false,lazy=false}:{src:string;alt:string;focus?:PortraitFocus;large?:boolean;lazy?:boolean}){
 return <figure className={"crown-portrait"+(large?" crown-portrait-large":"")}>
  <span className="crown-photo-window"><img className="crown-photo" src={src} alt={alt} loading={lazy?"lazy":"eager"} decoding="async" style={{objectPosition:positionCss(focus)}}/></span>
  <img className="crown-frame" src={FRAME_SRC} alt="" aria-hidden="true" width={1080} height={1350} draggable={false}/>
 </figure>;
}
export function PortraitEditor({src,alt,value,onChange,onSave,busy=false}:{src:string;alt:string;value:PortraitFocus;onChange:(value:PortraitFocus)=>void;onSave?:()=>void;busy?:boolean}){
 return <div className="cr-focus-editor">
  <CrownPortrait src={src} alt={alt} focus={value} large/>
  <details><summary>Adjust portrait framing</summary>
   <p>Move the photograph until your face sits comfortably inside the gold border. Your original photo stays intact.</p>
   <label>Horizontal position<input type="range" min={0} max={100} value={value.x} disabled={busy} onChange={e=>onChange({...value,x:Number(e.target.value)})}/></label>
   <label>Vertical position<input type="range" min={0} max={100} value={value.y} disabled={busy} onChange={e=>onChange({...value,y:Number(e.target.value)})}/></label>
   <div className="cr-focus-actions"><button type="button" className="cr-secondary" disabled={busy} onClick={()=>onChange({...DEFAULT_FOCUS})}>Reset framing</button>{onSave&&<button type="button" disabled={busy} onClick={onSave}>Save framing</button>}</div>
  </details>
 </div>;
}
export function SavedPortraitEditor({src,alt,focus,onSave,busy}:{src:string;alt:string;focus?:PortraitFocus;onSave:(value:PortraitFocus)=>void;busy:boolean}){
 const [value,setValue]=useState(()=>portraitFocus(focus));
 return <PortraitEditor src={src} alt={alt} value={value} onChange={setValue} onSave={()=>onSave(value)} busy={busy}/>;
}
