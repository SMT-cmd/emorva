import {useEffect,useState} from "react";
import {readAccountJson} from "./ExperienceState";

export default function SignupProvenancePrivacy(){
 const [recorded,setRecorded]=useState(false),[busy,setBusy]=useState(false),[note,setNote]=useState("");
 useEffect(()=>{
  let active=true;
  void readAccountJson<{recorded:boolean}>("/api/agent-signup-provenance",{cache:"no-store"})
    .then(result=>{if(active)setRecorded(result.recorded===true)})
    .catch(()=>{if(active)setNote("We couldn’t check your optional signup-link record. Refresh to retry.")});
  return ()=>{active=false};
 },[]);
 const erase=async()=>{
  if(busy)return;
  setBusy(true);setNote("");
  try{
   const result=await readAccountJson<{recorded:boolean}>("/api/agent-signup-provenance",{
    method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:"withdraw"})
   });
   if(result.recorded!==false)throw Error("Couldn’t confirm deletion.");
   setRecorded(false);setNote("Your optional signup-link record was removed. Existing account settings and credits are unchanged.");
  }catch(error){setNote(error instanceof Error?error.message:"Couldn’t confirm deletion. Try again.")}
  finally{setBusy(false)}
 };
 if(!recorded&&!note)return null;
 return <section>
  {recorded&&<><h3>Signup-link record</h3>
   <p>Remove your optional signup-link record from private referral measurement and your original agent’s anonymous signup total. This won’t change your agent or Crown entry.</p>
   <button type="button" className="member-secondary" disabled={busy} onClick={()=>void erase()}>{busy?"Removing…":"Remove optional signup-link record"}</button></>}
  {note&&<p role="status">{note}</p>}
 </section>;
}
