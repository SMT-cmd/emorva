import {ActionSheet,CompletionDialog} from "./CompletionDialog";
import {useState} from "react";
import {readAccountJson,useOnline} from "./ExperienceState";
export default function ReportProfile({memberId,connectionId,headers}:({memberId:string;connectionId?:never}|{memberId?:never;connectionId:string})&{headers:HeadersInit}){
 const [open,setOpen]=useState(false),[kind,setKind]=useState(""),[notice,setNotice]=useState(""),[busy,setBusy]=useState(false),[done,setDone]=useState(false),[acknowledged,setAcknowledged]=useState(false);
 const online=useOnline();
 if(done)return <>{!acknowledged?<CompletionDialog title="Report received." detail="The safety team will review it. The other person has not been notified." onDismiss={()=>setAcknowledged(true)}/>:<p role="status">Report received.</p>}</>;
 if(!open)return <button type="button" onClick={()=>setOpen(true)}>{connectionId?"Report connection":"Report profile"}</button>;
 return <ActionSheet title={connectionId?"Report connection":"Report profile"} onDismiss={()=>setOpen(false)} busy={busy}><form className="member-form" onSubmit={event=>{
  event.preventDefault();if(busy||!online||!kind)return;
  setBusy(true);setNotice("");
  void readAccountJson<{received?:boolean}>("/api/member-report",{method:"POST",headers,body:JSON.stringify({memberId,connectionId,kind})}).then(result=>{
   if(result.received!==true)throw new Error("This report has not been confirmed.");
   setDone(true);
  }).catch(error=>setNotice(error.message)).finally(()=>setBusy(false));
 }}>
 <label>{connectionId?"Why are you reporting this connection?":"Why are you reporting this profile?"}
 <select required value={kind} onChange={e=>setKind(e.target.value)}>
  <option value="">Choose a reason</option><option value="unwanted_contact">Unwanted contact</option><option value="misleading_profile">Misleading profile</option><option value="unsafe_behavior">Unsafe behavior</option><option value="other">Other</option>
 </select></label>
 <p>This report goes to the Emorva safety team. It does not message the other person or block them.</p>
 <div className="app-sheet-actions"><button type="submit" disabled={busy||!online||!kind}>{busy?"Sending…":"Send report"}</button> <button disabled={busy} type="button" onClick={()=>setOpen(false)}>Cancel</button></div>
 {notice&&<p role="alert">{notice}</p>}
 </form></ActionSheet>;
}
