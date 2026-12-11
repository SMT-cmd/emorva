import {useSyncExternalStore} from "react";
import {feedbackKind,feedbackTitle,type FeedbackKind} from "../shared/experience-feedback";
import "./experience-state.css";

function watchNetwork(listener:()=>void){
 addEventListener("online",listener);addEventListener("offline",listener);
 return ()=>{removeEventListener("online",listener);removeEventListener("offline",listener);};
}
export const useOnline=()=>useSyncExternalStore(watchNetwork,()=>navigator.onLine,()=>true);
export function NetworkNotice(){
 return useOnline()?null:<p className="experience-network" role="status"><StateGlyph kind="offline"/><span><strong>You’re offline.</strong> Changes can’t reach Emorva until you reconnect.</span></p>;
}
type NoticeKind=FeedbackKind;
export function StateGlyph({kind}:{kind:NoticeKind}){
 const paths={
  loading:"M12 21C9 18 3 14 3 8.5C3 3 9 2 12 7C15 2 21 3 21 8.5C21 14 15 18 12 21Z",
  "no-results":"M16 16l4 4m-2-8a6 6 0 1 1-12 0 6 6 0 0 1 12 0Zm-9 0h6",
  validation:"M4 5h16v14H4zM8 9h8m-8 4h4m4 3h.01",
  upload:"M12 16V3m-5 5 5-5 5 5M4 14v7h16v-7",
  saving:"M4 4h13l3 3v13H4zM8 4v6h8V4M8 20v-6h8v6",
  timeout:"M12 7v5l4 2m5-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
  "rate-limit":"M4 4h16v5l-6 4v7l-4-2v-5L4 9z",
  method:"M5 12h14M12 5v14M3 3l18 18",
  server:"M3 4h18v6H3zM3 14h18v6H3zM6 7h.01M6 17h.01",
  empty:"M4 5h16l2 10v4H2v-4L4 5Zm-2 9h6l2 2h4l2-2h6",
  error:"M12 3 2 21h20L12 3Zm0 7v4m0 3v.1",
  locked:"M6 11h12v10H6V11Zm3 0V7a3 3 0 0 1 6 0v4m-3 4v2",
  forbidden:"M12 2 4 6v5c0 5 3.4 8.1 8 11 4.6-2.9 8-6 8-11V6l-8-4Zm-3 10h6",
  expired:"M12 7v5l3 2m6-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
  missing:"M16 16l4 4m-2-8a6 6 0 1 1-12 0 6 6 0 0 1 12 0Zm-8 0h4",
  success:"M7 12.5l3.5 3.5L17 9",
  info:"M12 11v6m0-10v.1m9 4.9a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
  offline:"M3 9a14 14 0 0 1 18 0m-15 3a9 9 0 0 1 12 0m-9 3a5 5 0 0 1 6 0m-3 3v.1M3 3l18 18",
 };
 return <span className={"experience-glyph experience-glyph-"+kind} aria-hidden="true">{kind==="success"&&<svg className="experience-sparks" viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M24 1v5m0 36v5M1 24h5m36 0h5M7 7l4 4m26 26 4 4M41 7l-4 4M11 37l-4 4"/></svg>}<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">{kind==="success"&&<circle className="experience-check-ring" cx="12" cy="12" r="10" pathLength="100"/>}<path pathLength="100" d={paths[kind]}/></svg></span>;
}
export function Notice({kind,title,detail,onRetry,retryLabel="Try again",disabled=false,alert=false,centered=false}:{kind:NoticeKind;title:string;detail?:string;onRetry?:()=>void;retryLabel?:string;disabled?:boolean;alert?:boolean;centered?:boolean}){
 const urgent=alert||["error","validation","forbidden","expired","timeout","rate-limit","method","server"].includes(kind);
 return <div className={"experience-notice experience-"+kind+(centered&&kind==="success"?" experience-celebration":"")} role={urgent?"alert":"status"}>
 <StateGlyph kind={kind}/>
 <div className="experience-copy"><strong>{title}</strong>{detail&&<p>{detail}</p>}
 {(kind==="loading"||kind==="saving")&&<div className="experience-skeleton" aria-hidden="true"><span/><span/></div>}
 {onRetry&&<button className="experience-retry" type="button" disabled={disabled} onClick={onRetry}>{retryLabel}</button>}</div>
 </div>;
}
export class ExperienceError extends Error{
 constructor(message:string,public readonly status:number,public readonly kind:FeedbackKind=feedbackKind(status)){super(message);}
}

/** Retry is explicit and only supplied by callers for safe reads/status checks. */
export function FailureNotice({error,onRetry,disabled=false,retryLabel="Refresh status"}:{error:unknown;onRetry?:()=>void;disabled?:boolean;retryLabel?:string}){
 const online=useOnline();
 const kind=error instanceof ExperienceError?error.kind:online?"error":"offline";
 const recover=kind==="expired"||kind==="forbidden"||kind==="method"||kind==="rate-limit"||kind==="validation"?undefined:onRetry;
 const detail=error instanceof Error?error.message:undefined;
 return <><Notice alert kind={kind} title={feedbackTitle(kind)} detail={detail} onRetry={recover} retryLabel={retryLabel} disabled={disabled||!online}/>
 {kind==="expired"&&<a className="member-secondary" href="/app">Return to sign-in</a>}
 {kind==="forbidden"&&<a className="member-secondary" href="/app">Back to app</a>}
 {kind==="rate-limit"&&<p className="experience-limit-hint">Wait before making another attempt. No action is retried automatically.</p>}
 {kind==="method"&&<a className="member-secondary" href="/app">Back to app</a>}</>;
}

export async function readAccountJson<T>(endpoint:string,init:RequestInit={},timeout=9000):Promise<T>{
 try{
  const response=await fetch(endpoint,{...init,signal:init.signal?AbortSignal.any([init.signal,AbortSignal.timeout(timeout)]):AbortSignal.timeout(timeout)});
  let payload:T&{error?:string};
  try{payload=await response.json() as T&{error?:string};}
  catch(error){if(error instanceof DOMException&&(error.name==="TimeoutError"||error.name==="AbortError"))throw error;throw new ExperienceError("Emorva could not load this information.",response.ok?502:response.status||503);}
  if(!response.ok)throw new ExperienceError(typeof payload?.error==="string"?payload.error:"Emorva could not load this information.",response.status);
  if(!payload||typeof payload!=="object")throw new ExperienceError("Emorva could not confirm this response.",502);
  return payload;
 }catch(error){
  if(error instanceof ExperienceError)throw error;
  const timedOut=error instanceof DOMException&&error.name==="TimeoutError";
  throw new ExperienceError(timedOut?"Check the status before repeating a submitted action.":"Emorva could not connect.",timedOut?408:503,timedOut?"timeout":navigator.onLine?"error":"offline");
 }
}
