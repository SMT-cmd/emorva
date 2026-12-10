import {useEffect,useState} from "react";
import {readAccountJson,useOnline} from "./ExperienceState";

type AssuranceState="unverified"|"pending"|"passed"|"failed"|"expired";
type Assurance={enabled?:boolean;state:AssuranceState;url?:string};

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
 if(!enabled)return null;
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
 return <section aria-label="Age verification" className="age-assurance">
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
 </section>;
}
