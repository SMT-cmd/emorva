import {useEffect,useState} from "react";
import {Notice} from "./ExperienceState";

type Exchange={state:string;confirmed:boolean;details:{name?:string;age?:number;city?:string;region?:string}|null};
export function IntroExchange({id,init,state,online,onConfirmed}:{id:string;init:string;state:string;online:boolean;onConfirmed:()=>void|Promise<void>}){
 const [exchange,setExchange]=useState<Exchange>(), [err,setErr]=useState(""), [waiting,setWaiting]=useState(false), [seq,retry]=useState(0);
 const auth:Record<string,string>=init?{authorization:"tma "+init}:{};
 async function read(options:RequestInit,suffix=""){
  const res=await fetch("/api/intro-exchange"+suffix,{...options,cache:"no-store",referrerPolicy:"no-referrer"});
  const data=await res.json() as Partial<Exchange>|null;
  if(!res.ok||typeof data?.state!=="string"||typeof data.confirmed!=="boolean")throw Error("We couldn't confirm this introduction. Refresh to check its status.");
  return data as Exchange;
 }
 useEffect(()=>{
  if(!online){setExchange(undefined);return;}
  const controller=new AbortController();setExchange(undefined);setErr("");
  void read({headers:auth,signal:controller.signal},"?"+new URLSearchParams({id}))
   .then(data=>{if(!controller.signal.aborted)setExchange(data);})
   .catch(e=>{if(!controller.signal.aborted)setErr(e instanceof Error?e.message:"Couldn't load this introduction.");});
  return ()=>controller.abort();
 },[id,init,state,online,seq]);
 async function confirm(){
  if(waiting||!online)return;setWaiting(true);setErr("");
  try{const updated=await read({method:"POST",headers:{...auth,"content-type":"application/json"},body:JSON.stringify({id,confirm:true})});setExchange(updated);await onConfirmed();}
  catch(e){setErr(e instanceof Error?e.message:"Couldn't confirm. Refresh before trying again.");}
  finally{setWaiting(false);}
 }
 if(!online)return <Notice kind="offline" title="Reconnect to view this introduction." />;
 if(err)return <Notice kind="error" title={err} onRetry={()=>retry(n=>n+1)} retryLabel="Refresh introduction" />;
 if(!exchange)return <Notice kind="loading" title="Opening introduction." />;
 const details=exchange.details;
 return <section className="introduction-media" aria-label="Introduction and agreement">
  {details&&<div className="private-upload-list"><h4>{details.name||"Introduction"}{details.age?", "+details.age:""}</h4><p>{[details.city,details.region].filter(Boolean).join(" · ")}</p><p>Contact details are still private.</p></div>}
  {exchange.state==="both_accepted"&&(exchange.confirmed?<p role="status">You agreed to connect. Waiting for the other person to confirm.</p>:<div className="task-actions"><p>Do you want to connect? This confirms your decision only. It does not charge you or reveal contact details.</p><button className="member-primary" type="button" disabled={waiting} onClick={()=>void confirm()}>{waiting?"Confirming…":"Yes, I want to connect"}</button></div>)}
 </section>;
}
