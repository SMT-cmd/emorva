import {useSyncExternalStore} from "react";
import "./experience-state.css";

function watchNetwork(listener:()=>void){
 addEventListener("online",listener);addEventListener("offline",listener);
 return ()=>{removeEventListener("online",listener);removeEventListener("offline",listener);};
}
export const useOnline=()=>useSyncExternalStore(watchNetwork,()=>navigator.onLine,()=>true);
export function NetworkNotice(){
 return useOnline()?null:<p className="experience-network" role="status"><StateGlyph kind="offline"/><span><strong>You’re offline.</strong> Changes can’t reach Emorva until you reconnect.</span></p>;
}
type NoticeKind="loading"|"empty"|"error"|"locked"|"forbidden"|"expired"|"success"|"info";
export function StateGlyph({kind}:{kind:NoticeKind|"offline"|"missing"}){
 const paths={
  loading:"M12 3v3m0 12v3M3 12h3m12 0h3M6 6l2 2m8 8 2 2M18 6l-2 2m-8 8-2 2",
  empty:"M4 5h16l2 10v4H2v-4L4 5Zm-2 9h6l2 2h4l2-2h6",
  error:"M12 3 2 21h20L12 3Zm0 7v4m0 3v.1",
  locked:"M6 11h12v10H6V11Zm3 0V7a3 3 0 0 1 6 0v4m-3 4v2",
  forbidden:"M12 2 4 6v5c0 5 3.4 8.1 8 11 4.6-2.9 8-6 8-11V6l-8-4Zm-3 10h6",
  expired:"M12 7v5l3 2m6-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
  missing:"M16 16l4 4m-2-8a6 6 0 1 1-12 0 6 6 0 0 1 12 0Zm-8 0h4",
  success:"M4 12l5 5L20 6",
  info:"M12 11v6m0-10v.1m9 4.9a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
  offline:"M3 9a14 14 0 0 1 18 0m-15 3a9 9 0 0 1 12 0m-9 3a5 5 0 0 1 6 0m-3 3v.1M3 3l18 18",
 };
 return <span className="experience-glyph" aria-hidden="true"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"><path d={paths[kind]}/></svg></span>;
}
export function Notice({kind,title,detail,onRetry,retryLabel="Try again",disabled=false}:{kind:NoticeKind;title:string;detail?:string;onRetry?:()=>void;retryLabel?:string;disabled?:boolean}){
 const urgent=kind==="error";
 return <div className={"experience-notice experience-"+kind} role={urgent?"alert":"status"}>
 <StateGlyph kind={kind}/>
 <div className="experience-copy"><strong>{title}</strong>{detail&&<p>{detail}</p>}
 {kind==="loading"&&<div className="experience-skeleton" aria-hidden="true"><span/><span/></div>}
 {onRetry&&<button className="experience-retry" type="button" disabled={disabled} onClick={onRetry}>{retryLabel}</button>}</div>
 </div>;
}
export class ExperienceError extends Error{
 constructor(message:string,public readonly status:number){super(message);}
}

export async function readAccountJson<T>(endpoint:string,init:RequestInit={},timeout=9000):Promise<T>{
 try{
  const response=await fetch(endpoint,{...init,signal:AbortSignal.timeout(timeout)});
  let payload:T&{error?:string};
  try{payload=await response.json() as T&{error?:string};}
  catch{throw new ExperienceError("Emorva could not load this information.",response.status||503);}
  if(!response.ok)throw new ExperienceError(payload.error||"Emorva could not load this information.",response.status);
  return payload;
 }catch(error){
  if(error instanceof ExperienceError)throw error;
  throw new ExperienceError(error instanceof DOMException&&error.name==="TimeoutError"?"Emorva is taking longer than expected.":"Emorva could not connect.",503);
 }
}
