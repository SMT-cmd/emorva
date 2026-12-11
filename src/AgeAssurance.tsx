import {useEffect,useRef,useState,type FormEvent} from "react";
import {Notice,readAccountJson,useOnline} from "./ExperienceState";
import "./age-declaration.css";

type AssuranceState="unverified"|"pending"|"passed"|"failed"|"expired";
type Assurance={enabled?:boolean;state:AssuranceState;url?:string};

type DeclarationStatus="loading"|"needed"|"recorded"|"unavailable"|"save-uncertain";
const declarationEndpoint="/api/age-declaration";

export function AgeDeclaration({init=""}:{init?:string}){
 const authorization:Record<string,string>=init?{authorization:"tma "+init}:{};
 const online=useOnline();
 const [status,setStatus]=useState<DeclarationStatus>("loading");
 const [probe,setProbe]=useState(0);
 const [age,setAge]=useState("");
 const [confirmed,setConfirmed]=useState(false);
 const [fieldError,setFieldError]=useState<"age"|"confirmation"|null>(null);
 const [saving,setSaving]=useState(false);
 const sending=useRef(false);
 const focusResult=useRef(false);
 const resultRegion=useRef<HTMLDivElement>(null);
 const ageField=useRef<HTMLInputElement>(null);
 const confirmationField=useRef<HTMLInputElement>(null);

 useEffect(()=>{
  if(!online)return;
  let current=true;
  void readAccountJson<{recorded:boolean}>(declarationEndpoint,{cache:"no-store",headers:authorization}).then(value=>{
   if(typeof value?.recorded!=="boolean")throw new Error("Declaration status unavailable.");
   if(current)setStatus(existing=>existing==="loading"?value.recorded?"recorded":"needed":existing);
  }).catch(()=>{
   if(current)setStatus(existing=>existing==="loading"?"unavailable":existing);
  });
  return ()=>{current=false;};
 },[online,probe,init]);

 useEffect(()=>{
  if(status==="recorded"){
   setAge("");
   setConfirmed(false);
  }
  if(focusResult.current&&(status==="recorded"||status==="save-uncertain"||status==="unavailable")){
   focusResult.current=false;
   resultRegion.current?.focus();
  }
  if(focusResult.current&&status==="needed"){
   focusResult.current=false;
   ageField.current?.focus();
  }
 },[status]);

 function checkDeclaration(){
  focusResult.current=true;
  setStatus("loading");
  setProbe(n=>n+1);
 }

 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(status!=="needed"||sending.current||!online)return;
  const years=age.trim();
  if(!/^[0-9]{2}$/.test(years)||Number(years)<18){
   setFieldError("age");
   ageField.current?.focus();
   return;
  }
  if(!confirmed){
   setFieldError("confirmation");
   confirmationField.current?.focus();
   return;
  }
  sending.current=true;
  focusResult.current=true;
  setSaving(true);
  setFieldError(null);
  try{
   const result=await readAccountJson<{recorded:boolean}>(declarationEndpoint,{
    method:"POST",headers:{...authorization,"content-type":"application/json"},body:JSON.stringify({age:Number(years),confirmed:true}),
   });
   if(result?.recorded!==true)throw new Error("Declaration could not be confirmed.");
   setStatus("recorded");
  }catch{
   setStatus("save-uncertain");
  }finally{
   sending.current=false;
   setSaving(false);
  }
 }

 return <section className="account-age-declaration" aria-labelledby="account-age-declaration-title">
  <h3 id="account-age-declaration-title">Age declaration</h3>
  {status==="recorded"?<div tabIndex={-1} ref={resultRegion}><Notice kind="success" title="Declaration recorded" detail="Your age hasn’t been independently verified. The declaration does not unlock member search, matching, payments or media sharing."/></div>:
   <>
    <p>Confirm that you’re 18 or older. We save your confirmation, not the age you enter. This does not verify your age.</p>
    {!online&&<Notice kind="info" title="You’re offline." detail="Reconnect to check or save your declaration."/>}
    {status==="loading"&&online&&<Notice kind="loading" title="Checking your declaration…"/>}
    {status==="unavailable"&&<div tabIndex={-1} ref={resultRegion}><Notice kind="error" title="Couldn’t check your declaration." onRetry={checkDeclaration} retryLabel="Check declaration" disabled={!online}/></div>}
    {status==="save-uncertain"&&<div tabIndex={-1} ref={resultRegion}><Notice kind="error" title="We couldn’t confirm your declaration was saved." detail="Check before submitting again." onRetry={checkDeclaration} retryLabel="Check declaration" disabled={!online}/></div>}
    {status==="needed"&&<form noValidate onSubmit={submit} aria-busy={saving}>
     <label className="account-age-field">
      <span>Age (in years)</span>
      <input ref={ageField} type="text" inputMode="numeric" autoComplete="off" pattern="[0-9]{2}" required
       value={age} disabled={saving} aria-invalid={fieldError==="age"||undefined}
       aria-describedby={fieldError==="age"?"account-age-error":undefined}
       onChange={e=>{setAge(e.target.value);if(fieldError==="age")setFieldError(null);}}/>
     </label>
     <label className="account-age-confirmation">
      <input ref={confirmationField} type="checkbox" required checked={confirmed} disabled={saving}
       aria-invalid={fieldError==="confirmation"||undefined}
       aria-describedby={fieldError==="confirmation"?"account-age-error":undefined}
       onChange={e=>{setConfirmed(e.target.checked);if(fieldError==="confirmation")setFieldError(null);}}/>
      <span>I confirm I’m 18 or older.</span>
     </label>
     {fieldError&&<p id="account-age-error" className="account-age-error" role="alert">
      {fieldError==="age"?"Enter an age from 18 to 99 in whole years.":"Check the box to confirm you’re 18 or older."}
     </p>}
     <button type="submit" className="member-primary" disabled={saving||!online}>{saving?"Saving…":"Save declaration"}</button>
    </form>}
   </>}
 </section>;
}

export default function AgeAssurance({onVerified}:{onVerified:()=>void}){
 const online=useOnline();
 const [enabled,setEnabled]=useState(false);
 const [state,setState]=useState<AssuranceState>("unverified");
 const [link,setLink]=useState("");
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 useEffect(()=>{
  if(!online)return;
  let active=true;
  void readAccountJson<Assurance>("/api/age-assurance",{cache:"no-store"}).then(value=>{
   if(active){setEnabled(value.enabled===true);if(value.state)setState(value.state);}
  }).catch(()=>{});
  return ()=>{active=false;};
 },[online]);

 async function run(action:"begin"|"check"){
  if(!online||busy)return;
  setBusy(true);setError("");
  try{
   const value=await readAccountJson<Assurance>("/api/age-assurance",{
    method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action}),
   });
   setState(value.state);
   if(action==="begin")setLink(value.url??"");
   if(value.state!=="pending")setLink("");
   if(value.state==="passed")onVerified();
  }catch(error){setError(error instanceof Error?error.message:"Couldn’t check age verification.");}
  finally{setBusy(false);}
 }
 return <>
  {state!=="passed"&&<AgeDeclaration/>}
  {enabled&&<section aria-label="Age verification" className="age-assurance">
  <h3>Verify your age</h3>
  <p role="status">{state==="pending"?"Complete the verification and check your result here.":state==="expired"?"This verification link expired. Start again when ready.":state==="failed"?"Verification did not confirm that you are 18 or older.":state==="passed"?"Age verified.":"Use the verification provider to confirm you are 18 or older."}</p>
  {state!=="passed"&&<div className="member-action-row">
   {!link&&<button className="member-secondary" type="button" disabled={busy||!online} onClick={()=>void run("begin")}>
    {state==="pending"?"Get verification link":"Start age verification"}
   </button>}
   {link&&online&&<a className="member-secondary" href={link} target="_blank" rel="noopener noreferrer">Open verification provider</a>}
   {state==="pending"&&<button className="member-secondary" type="button" disabled={busy||!online} onClick={()=>void run("check")}>Check verification</button>}
  </div>}
  {error&&<p role="alert">{error}</p>}
  </section>}
 </>;
}
