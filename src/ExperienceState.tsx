import {useSyncExternalStore} from "react";
import "./experience-state.css";

function watchNetwork(listener:()=>void){
 addEventListener("online",listener);addEventListener("offline",listener);
 return ()=>{removeEventListener("online",listener);removeEventListener("offline",listener);};
}
export const useOnline=()=>useSyncExternalStore(watchNetwork,()=>navigator.onLine,()=>true);
export function NetworkNotice(){
 return useOnline()?null:<p className="experience-network" role="status">You’re offline. Changes can’t reach Emorva until you reconnect.</p>;
}
type NoticeKind="loading"|"empty"|"error"|"locked"|"success"|"info";
export function Notice({kind,title,detail,onRetry,retryLabel="Try again",disabled=false}:{kind:NoticeKind;title:string;detail?:string;onRetry?:()=>void;retryLabel?:string;disabled?:boolean}){
 const urgent=kind==="error";
 return <div className={"experience-notice experience-"+kind} role={urgent?"alert":"status"}>
 <strong>{title}</strong>{detail&&<p>{detail}</p>}
 {onRetry&&<button className="experience-retry" type="button" disabled={disabled} onClick={onRetry}>{retryLabel}</button>}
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
