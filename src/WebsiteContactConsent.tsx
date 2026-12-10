import {useEffect,useState,type FormEvent} from "react";
import {ExperienceError,readAccountJson,useOnline} from "./ExperienceState";

const jsonHeaders={"content-type":"application/json"};
const errorText=(error:unknown)=>error instanceof Error?error.message:"Emorva could not confirm this change.";

export function PrivateContactSettings(){
 const online=useOnline();
 const [open,setOpen]=useState(false),[loaded,setLoaded]=useState(false);
 const [email,setEmail]=useState(""),[phone,setPhone]=useState("");
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),[saved,setSaved]=useState(false);
 const load=async()=>{
  if(!online||busy)return;
  setBusy(true);setError("");
  try{
   const details=await readAccountJson<{email:string;phone:string}>("/api/private-profile",{cache:"no-store"});
   setEmail(details.email);setPhone(details.phone);setLoaded(true);
  }catch(error){setError(errorText(error));}
  finally{setBusy(false);}
 };
 async function save(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(!online||busy||!loaded)return;
  setBusy(true);setSaved(false);setError("");
  try{
   await readAccountJson("/api/private-profile",{method:"POST",headers:jsonHeaders,body:JSON.stringify({email,phone})});
   setSaved(true);
  }catch(error){setError(errorText(error));}
  finally{setBusy(false);}
 }
 return <details onToggle={event=>{
  const visible=event.currentTarget.open;
  setOpen(visible);
  if(visible&&!loaded)void load();
 }}>
  <summary>Private contact details</summary>
  {open&&<div className="member-details-body">
   {loaded?<form className="member-form" onSubmit={event=>void save(event)}>
    <label>Private email <input type="email" autoComplete="email" required maxLength={254} value={email} onChange={event=>{setEmail(event.target.value);setSaved(false);}}/></label>
    <label>Phone with country code <input type="tel" autoComplete="tel" maxLength={16} placeholder="+234…" value={phone} onChange={event=>{setPhone(event.target.value);setSaved(false);}}/></label>
    <p>Saving your details keeps them private. Choose phone sharing within each introduction.</p>
    <button className="member-secondary" disabled={busy||!online} type="submit">{busy?"Saving…":"Save private details"}</button>
   </form>:busy?<p role="status">Loading private details…</p>:<button className="member-secondary" type="button" disabled={!online} onClick={()=>void load()}>Load private details</button>}
   {saved&&<p role="status">Private details saved.</p>}
   {error&&<p role="alert">{error}</p>}
  </div>}
 </details>;
}

type Consent={available:boolean;approved?:boolean;contact?:string|null};

export function WebsiteContactConsent({connectionId}:{connectionId:string}){
 const online=useOnline();
 const [consent,setConsent]=useState<Consent|null>(null);
 const [checking,setChecking]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const [revision,setRevision]=useState(0);
 const refresh=()=>setRevision(value=>value+1);
 useEffect(()=>{
  let active=true;
  setConsent(null);setError("");
  if(!online){setChecking(false);return;}
  setChecking(true);
  void readAccountJson<Consent>("/api/contact-consent?introductionId="+encodeURIComponent(connectionId),{cache:"no-store"})
   .then(value=>{if(active)setConsent(value);})
   .catch(error=>{
    if(active&&!(error instanceof ExperienceError&&[403,404].includes(error.status)))setError(errorText(error));
   }).finally(()=>{if(active)setChecking(false);});
  return ()=>{active=false;};
 },[connectionId,online,revision]);
 async function save(approve:boolean){
  if(!online||busy||!consent?.available)return;
  setBusy(true);setError("");
  setConsent(current=>current?{...current,contact:null}:current);
  try{
   const value=await readAccountJson<{approved:boolean}>("/api/contact-consent",{
    method:"POST",headers:jsonHeaders,body:JSON.stringify({introductionId:connectionId,approve}),
   });
   if(value.approved!==approve)throw new Error("Emorva could not confirm your choice.");
   refresh();
  }catch(error){setError(errorText(error));}
  finally{setBusy(false);}
 }
 if(!online)return null;
 if(!consent?.available)return error?<p role="alert">{error} <button type="button" onClick={refresh}>Check phone sharing again</button></p>:null;
 return <div className="website-contact-consent">
  <p>{consent.approved?"You approved phone sharing.":"Phone sharing is optional. Both people must agree."}</p>
  {consent.contact&&<p>Shared phone <a href={"tel:"+consent.contact}>{consent.contact}</a></p>}
  <button type="button" disabled={checking||busy} onClick={()=>void save(!consent.approved)}>
   {busy?"Saving…":consent.approved?"Withdraw phone sharing":"Approve phone sharing"}
  </button>{" "}
  {consent.approved&&!consent.contact&&<button type="button" disabled={checking||busy} onClick={refresh}>Check sharing status</button>}
  {error&&<p role="alert">{error}</p>}
  {!consent.approved&&<p><a href="/app?view=profile#private-details">Manage private contact details</a></p>}
 </div>;
}
