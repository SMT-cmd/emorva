import {useEffect,useId,useRef,useState} from "react";
import {createPortal} from "react-dom";
import {StateGlyph} from "./ExperienceState";
import "./completion-dialog.css";
type Action={label:string;run?:()=>void;href?:string};
type Props={title:string;detail?:string;primary?:Action;secondary?:Action;onDismiss:()=>void};
/** A confirmed event, never a persisted status. Native top layer makes the background inert. */
export function CompletionDialog({title,detail,primary={label:"Done"},secondary,onDismiss}:Props){
 const dialog=useRef<HTMLDialogElement>(null),previous=useRef<HTMLElement|null>(null);
 const timer=useRef<number|undefined>(undefined),closing=useRef(false);
 const [leaving,setLeaving]=useState(false);
 const titleId=useId(),detailId=useId();
 useEffect(()=>{
  const node=dialog.current;
  if(!node)return;
  previous.current=document.activeElement instanceof HTMLElement?document.activeElement:null;
  if(!node.open)node.showModal();
  return ()=>{
   if(timer.current!==undefined)window.clearTimeout(timer.current);
   if(node.open)node.close();
   if(previous.current?.isConnected)previous.current.focus({preventScroll:true});
  };
 },[]);
 const exit=(action?:Action)=>{
  if(closing.current)return;
  closing.current=true;
  const finish=()=>{if(dialog.current?.open)dialog.current.close();onDismiss();if(action?.href)window.location.assign(action.href);else action?.run?.();};
  if(window.matchMedia("(prefers-reduced-motion: reduce)").matches){finish();return;}
  setLeaving(true);timer.current=window.setTimeout(finish,180);
 };
 return createPortal(<dialog ref={dialog} className={"app-completion experience-success experience-celebration"+(leaving?" is-leaving":"")} aria-labelledby={titleId} aria-describedby={detail?detailId:undefined} onCancel={e=>{e.preventDefault();exit();}}>
  <div className="app-completion-content">
   <StateGlyph kind="success"/>
   <h2 id={titleId}>{title}</h2>
   {detail&&<p id={detailId}>{detail}</p>}
   <div className="app-completion-actions">
    {primary.href?<a autoFocus className="app-completion-primary" href={primary.href} onClick={e=>{e.preventDefault();exit(primary);}}>{primary.label}</a>:<button autoFocus className="app-completion-primary" type="button" onClick={()=>exit(primary)}>{primary.label}</button>}
    {secondary&&<button className="app-completion-secondary" type="button" onClick={()=>exit(secondary)}>{secondary.label}</button>}
   </div>
  </div>
 </dialog>,document.body);
}

/** Actual pending work, not a simulated delay. */
export function PendingMoment({title,detail="Wait for Emorva to confirm the outcome."}:{title:string;detail?:string}){
 const dialog=useRef<HTMLDialogElement>(null),label=useId(),description=useId();
 useEffect(()=>{
  const node=dialog.current;if(!node)return;
  const before=document.activeElement instanceof HTMLElement?document.activeElement:null;
  if(!node.open)node.showModal();
  return ()=>{if(node.open)node.close();if(before?.isConnected)before.focus({preventScroll:true});};
 },[]);
 return createPortal(<dialog ref={dialog} className="app-completion app-pending" aria-labelledby={label} aria-describedby={description} onCancel={event=>event.preventDefault()} aria-busy="true">
  <div className="app-completion-content" role="status" aria-live="polite">
   <div className="app-pending-art" aria-hidden="true"><span/><svg viewBox="0 0 100 100" width="80" height="80" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"><path pathLength="100" d="M50 81C37 72 18 59 18 39a17 17 0 0 1 32-7 17 17 0 0 1 32 7C82 59 63 72 50 81Z"/></svg></div>
   <h2 id={label} tabIndex={-1} autoFocus>{title}</h2><p id={description}>{detail}</p><div className="app-pending-track" aria-hidden="true"><i/></div>
  </div>
 </dialog>,document.body);
}

/** Deliberate user-controlled form sheet; dismissing it never submits the form. */
export function ActionSheet({title,children,onDismiss,busy=false}:{title:string;children:React.ReactNode;onDismiss:()=>void;busy?:boolean}){
 const dialog=useRef<HTMLDialogElement>(null),label=useId(),timer=useRef<number|undefined>(undefined),closing=useRef(false);
 const [leaving,setLeaving]=useState(false);
 useEffect(()=>{
  const node=dialog.current;if(!node)return;
  const before=document.activeElement instanceof HTMLElement?document.activeElement:null;
  if(!node.open)node.showModal();
  return ()=>{if(timer.current!==undefined)window.clearTimeout(timer.current);if(node.open)node.close();if(before?.isConnected)before.focus({preventScroll:true});};
 },[]);
 const close=()=>{if(busy||closing.current)return;closing.current=true;const done=()=>{dialog.current?.close();onDismiss();};if(window.matchMedia("(prefers-reduced-motion: reduce)").matches){done();return;}setLeaving(true);timer.current=window.setTimeout(done,180);};
 return createPortal(<dialog ref={dialog} className={"app-completion app-action-sheet"+(leaving?" is-leaving":"")} aria-labelledby={label} onCancel={e=>{e.preventDefault();close();}} aria-busy={busy}>
   <header className="app-sheet-header"><h2 id={label}>{title}</h2><button type="button" aria-label="Close review" disabled={busy} onClick={close}>×</button></header>
   {children}
 </dialog>,document.body);
}
