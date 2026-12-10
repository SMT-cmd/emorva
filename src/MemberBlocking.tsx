import {useState} from "react";
import {readAccountJson,useOnline} from "./ExperienceState";
import ReportProfile from "./ReportProfile";

export type BlockEntry={memberId:string;createdAt:string};
type Action={memberId?:string;connectionId?:string};
export function BlockMember({target,headers,onConfirmed}:{target:Action;headers:HeadersInit;onConfirmed:()=>void}){
 const online=useOnline(),[confirm,setConfirm]=useState(false),[busy,setBusy]=useState(false),[note,setNote]=useState("");
 async function block(){
  if(!online||busy)return;
  setBusy(true);setNote("");
  try{
   const r=await readAccountJson<{blocked?:boolean}>("/api/member-blocking",{method:"POST",headers,body:JSON.stringify({action:"block",...target})});
   if(r.blocked!==true)throw new Error("Blocking has not been confirmed.");
   onConfirmed();
  }catch(error){setNote(error instanceof Error?error.message:"Blocking has not been confirmed.");}
  finally{setBusy(false);}
 }
 return <div className="member-safety-actions">
 {!confirm?<button className="member-secondary" type="button" onClick={()=>setConfirm(true)}>Block account</button>:
  <><p>Blocking ends contact and sharing on existing requests. The other person won’t be notified.</p>
  <button className="member-secondary" type="button" onClick={()=>void block()} disabled={!online||busy}>{busy?"Blocking…":"Confirm block"}</button>
  <button className="member-secondary" type="button" onClick={()=>{setConfirm(false);setNote("");}} disabled={busy}>Cancel</button></>}
 {note&&<p role="alert">{note}</p>}
 </div>;
}
export function BlockingSettings({items,headers,reporting,onChange}:{items:BlockEntry[];headers:HeadersInit;reporting:boolean;onChange:()=>void}){
 const online=useOnline(),[active,setActive]=useState<string|null>(null),[note,setNote]=useState(""),[busy,setBusy]=useState(false);
 async function unblock(id:string){
  if(busy||!online)return;
  setBusy(true);setNote("");
  try{
   const r=await readAccountJson<{blocked?:boolean}>("/api/member-blocking",{method:"POST",headers,body:JSON.stringify({action:"unblock",memberId:id})});
   if(r.blocked!==false)throw new Error("Unblocking has not been confirmed.");
   setActive(null);setNote("Account unblocked. Old requests and contact permissions stay closed.");onChange();
  }catch(error){setNote(error instanceof Error?error.message:"Unblocking has not been confirmed.");}
  finally{setBusy(false);}
 }
 return <details className="member-details"><summary>Blocked accounts ({items.length})</summary>
 <div className="member-details-body"><p>Only you can see the accounts you blocked. Unblocking never reopens an old request.</p>
 {items.map(item=><div className="member-safety-actions" key={item.memberId}>
   <strong>Account ending {item.memberId.slice(-6)}</strong><small>Blocked {item.createdAt.slice(0,10)}</small>
   {active===item.memberId?<><button className="member-secondary" type="button" disabled={busy||!online} onClick={()=>void unblock(item.memberId)}>Confirm unblock</button>
   <button className="member-secondary" type="button" disabled={busy} onClick={()=>setActive(null)}>Cancel</button></>:
   <button className="member-secondary" type="button" disabled={busy} onClick={()=>setActive(item.memberId)}>Unblock account</button>}
   {reporting&&<ReportProfile memberId={item.memberId} headers={headers}/>}
 </div>)}
 {note&&<p role="status">{note}</p>}
 </div></details>;
}
