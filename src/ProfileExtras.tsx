import {useEffect,useState,type FormEvent} from "react";
import {LocationFields} from "./LocationFields";
import {canonicalState} from "../shared/nigeria-locations";
import {PrivateProfileMedia} from "./IntroductionMedia";

export default function ProfileExtras({init}:{init:string}){
 const [gender,setGender]=useState(""),[state,setState]=useState(""),[lga,setLga]=useState(""),[message,setMessage]=useState(""),[busy,setBusy]=useState(false);
 const headers={"authorization":"tma "+init};
 useEffect(()=>{
  const controller=new AbortController();
  void fetch("/api/demographics",{headers,signal:controller.signal}).then(async response=>{
   if(!response.ok)throw Error("Unable to load registration details.");
   const details=await response.json() as {gender:string;state:string;lga?:string};
   setGender(details.gender);
   setState(canonicalState(details.state));
   setLga(details.lga||"");
  }).catch(()=>{if(!controller.signal.aborted)setMessage("Unable to load registration details.");});
  return ()=>controller.abort();
 },[init]);

 async function save(event:FormEvent){
  event.preventDefault();
  if(!state){setMessage("Choose your state first.");return;}
  setBusy(true);
  setMessage("");
  try{
   const response=await fetch("/api/demographics",{method:"POST",headers:{...headers,"content-type":"application/json"},body:JSON.stringify({gender,state,lga})});
   const result=await response.json() as {error?:string};
   if(!response.ok)throw Error(result.error||"Unable to save");
   setMessage("Details saved.");
  }catch(error){setMessage(error instanceof Error?error.message:"Unable to save");}
  finally{setBusy(false);}
 }

 return <section className="desk-panel"><h2>Registration details</h2><p>Use your state or region for matching preferences.</p>
  <form className="desk-form" onSubmit={save}>
   <label>Gender<select required value={gender} onChange={event=>setGender(event.target.value)}><option value="">Select</option><option value="female">Woman</option><option value="male">Man</option><option value="nonbinary">Nonbinary</option><option value="prefer_not_to_say">Prefer not to say</option></select></label>
   <LocationFields state={state} lga={lga} onState={value=>{setState(value);setLga("");}} onLga={setLga}/>
   <button className="desk-primary" disabled={busy}>Save details</button>
  </form>
  <p role="status">{message}</p>
  <PrivateProfileMedia init={init}/>
 </section>;
}
