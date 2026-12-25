import {useState} from "react";
import {readAccountJson} from "./ExperienceState";
export function FounderFreeConnection({id,onCompleted}:{id:string;onCompleted:()=>void|Promise<void>}){
 const [busy,setBusy]=useState(false),[error,setError]=useState("");
 async function complete(){
  if(busy)return;setBusy(true);setError("");
  try{
   const result=await readAccountJson<{state:string;founderComplimentary:boolean}>("/api/intro-founder-free",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({id,confirmed:true}),cache:"no-store",referrerPolicy:"no-referrer"});
   if(result.state!=="completed"||result.founderComplimentary!==true)throw new Error("Completion could not be verified.");
   await onCompleted();
  }catch(e){setError(e instanceof Error?e.message:"Check your sharing choices and try again.");}
  finally{setBusy(false);}
 }
 return <section className="website-contact-consent" aria-label="Complimentary founder connection">
  <h3>Founder connection</h3><p>There is no fee for your verified Founder account. Both people must still agree and save the contact details they choose to share.</p>
  <button className="member-primary" type="button" disabled={busy} onClick={()=>void complete()}>{busy?"Confirming…":"Confirm free connection"}</button>
  {error&&<p role="alert">{error}</p>}
 </section>;
}
