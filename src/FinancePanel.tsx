import {useEffect,useState,type FormEvent} from "react";
import {useOnline} from "./ExperienceState";

type Charge={connectionId:string;spendId:string;units:number;chargedAt:string;pairedSpendId?:string;pairedUnits?:number};
type Exception={connectionId:string;issue:string};
type Queue={charges:Charge[];exceptions:Exception[];reversalsEnabled:boolean};
type Result={state:string;reversal:{id:string;units:number;pairedUnits?:number};replayed:boolean};
const path="/api/finance-operations";
const reasons=[
 ["service_unavailable","The service was unavailable"],
 ["support_dispute","A support dispute was upheld"],
 ["verified_error","A charge error was verified"],
] as const;
const exceptionLabels:Record<string,string>={
 missing_charge:"Completed connection with no charge record",
 charge_state_mismatch:"Charge and connection status do not match",
 reversal_state_mismatch:"Reversal and connection status do not match",
};
const units=(n:number)=>`${n.toLocaleString()} website credits`;
async function readQueue(receipt=""){
 const response=await fetch(path+(receipt?"?receipt="+encodeURIComponent(receipt):""),{cache:"no-store"});
 if(!response.ok)throw new Error(response.status===403?"Your Finance access has changed.":"The Finance queue is not available.");
 return await response.json() as Queue;
}

export default function FinancePanel(){
 const online=useOnline();
 const [queue,setQueue]=useState<Queue|null>(null),[selected,setSelected]=useState<Charge|null>(null);
 const [receipt,setReceipt]=useState(""),[appliedReceipt,setAppliedReceipt]=useState("");
 const [caseRef,setCaseRef]=useState(""),[reason,setReason]=useState(""),[reviewed,setReviewed]=useState(false);
 const [status,setStatus]=useState(""),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true);
 const clear=()=>{setSelected(null);setCaseRef("");setReason("");setReviewed(false);};
 useEffect(()=>{
  let active=true;
  void readQueue().then(data=>{if(active)setQueue(data);}).catch((error:unknown)=>{if(active)setStatus(error instanceof Error?error.message:"The Finance queue is not available.");}).finally(()=>{if(active)setLoading(false);});
  return ()=>{active=false;};
 },[]);
 async function refresh(value:string){
  if(!online||busy||loading)return;
  setLoading(true);setQueue(null);setStatus("");clear();
  try{setQueue(await readQueue(value));setAppliedReceipt(value);}
  catch(error){setStatus(error instanceof Error?error.message:"The Finance queue is not available.");}
  finally{setLoading(false);}
 }
 async function reverse(event:FormEvent){
  event.preventDefault();
  if(!selected||!caseRef||!reviewed||!reason||busy||loading||!online)return;
  setBusy(true);setStatus("");
  try{
   const response=await fetch(path,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({spendId:selected.spendId,caseRef,reason,reviewed})});
   const result=await response.json() as Result&{error?:string};
   if(!response.ok){
    if(response.status===403||response.status===401){setQueue(null);clear();}
    throw new Error(result.error||"The reversal was not confirmed.");
   }
   if(result.state!=="credits_restored"||!Number.isSafeInteger(result.reversal?.units)||!result.reversal.id)throw new Error("The reversal could not be confirmed. Check the case before trying again.");
   clear();
   setStatus(result.reversal.pairedUnits
    ?`${units(result.reversal.units)} restored to the finder and ${units(result.reversal.pairedUnits)} to the other member. No bank refund was issued.`
    :`${units(result.reversal.units)} restored. No bank refund was issued.`);
   // Remove the resolved row before requesting a fresh server snapshot.
   setQueue(q=>q?{...q,charges:q.charges.filter(x=>x.spendId!==selected.spendId)}:q);
   try{setQueue(await readQueue(appliedReceipt));}catch{setQueue(null);}
  }catch(error){
   setStatus(error instanceof Error?error.message:"The reversal could not be confirmed. Check the case before trying again.");
  }finally{setBusy(false);}
 }
 return <section className="desk-panel" aria-labelledby="finance-operations">
  <h2 id="finance-operations">Finance review</h2>
  <p>Review website-credit charges and restore credits when appropriate. A restore closes the paid connection and does not send cash back.</p>
  {status&&<p role="status" aria-live="polite">{status}</p>}
  {loading&&<p role="status">Loading Finance cases…</p>}
  <form onSubmit={event=>{event.preventDefault();void refresh(receipt.trim());}}>
   <label>Website receipt reference<input value={receipt} onChange={event=>setReceipt(event.target.value)} maxLength={80} autoComplete="off" placeholder="Leave blank for the recent queue"/></label>
   <div className="desk-actions"><button type="submit" disabled={busy||loading||!online}>Find a charge</button><button type="button" disabled={busy||loading||!online} onClick={()=>{setReceipt("");void refresh("");}}>Show recent charges</button></div>
  </form>
  {queue&&<>
   {queue.charges.length===0&&<p>{appliedReceipt?"No eligible website charge matches this reference.":"No recent website charges need review."}</p>}
   {queue.charges.map(charge=><article className="desk-entry" key={charge.spendId}>
    <div><strong>{charge.pairedUnits?"Two-member checkout":units(charge.units)}</strong><small>{charge.chargedAt} UTC</small>
     <small>{charge.pairedUnits?`Finder: ${units(charge.units)} · `:""}Receipt <code style={{overflowWrap:"anywhere"}}>{charge.spendId}</code></small>
     {charge.pairedUnits&&<small>Other member: {units(charge.pairedUnits)} · Receipt <code style={{overflowWrap:"anywhere"}}>{charge.pairedSpendId}</code></small>}
    </div>
    {queue.reversalsEnabled&&<div className="desk-actions"><button type="button" disabled={busy||loading||!online} aria-pressed={selected?.spendId===charge.spendId} onClick={()=>{clear();setSelected(charge);setStatus("");}}>Review credit restore</button></div>}
   </article>)}
   {!queue.reversalsEnabled&&<p>Credit reversals are not enabled.</p>}
   <h3>Reconciliation exceptions</h3>
   {queue.exceptions.length===0?<p>No exceptions in the current queue.</p>:queue.exceptions.map(item=><article className="desk-entry" key={item.connectionId}>
    <div><strong>{exceptionLabels[item.issue]||"Needs reconciliation"}</strong><small>Connection <code style={{overflowWrap:"anywhere"}}>{item.connectionId}</code></small></div>
   </article>)}
  </>}
  {selected&&<form onSubmit={event=>void reverse(event)} aria-label="Reviewed credit reversal">
   <h3>{selected.pairedUnits?"Restore both charges":`Restore ${units(selected.units)}`}</h3>
   <p>{selected.pairedUnits?`Restore ${units(selected.units)} to the finder and ${units(selected.pairedUnits)} to the other member. `:""}Check the support record before continuing. Future access to the paid connection will end.</p>
   <label>Internal support case reference<input value={caseRef} onChange={event=>setCaseRef(event.target.value)} required minLength={3} maxLength={80} autoComplete="off" pattern="[A-Za-z0-9_\-]+" placeholder="CASE-12345"/></label>
   <label>Decision reason<select value={reason} onChange={event=>setReason(event.target.value)} required><option value="">Choose a reason</option>{reasons.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
   <label><span><input type="checkbox" checked={reviewed} onChange={event=>setReviewed(event.target.checked)} style={{width:"auto",minHeight:0}}/> {selected.pairedUnits?"I matched both receipts to the support case and reviewed the combined reversal.":"I matched this exact receipt to the support case and reviewed the decision."}</span></label>
   <div className="desk-actions"><button type="submit" disabled={busy||!online||!reviewed||!caseRef||!reason}>Confirm credit restore</button><button type="button" disabled={busy} onClick={clear}>Cancel review</button></div>
  </form>}
 </section>;
}
