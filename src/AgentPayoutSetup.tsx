import {useEffect,useState} from "react";
type Req={id:string;agent_id:string;beneficiary_name:string;bank_name:string;last_four:string;subaccount:string|null;verified_at:string|null};
type ApiResult={error?:string;requests?:Req[];request?:Req|null};
async function api(founder:boolean,data?:object):Promise<ApiResult|null>{
 const response=await fetch("/api/agent-payout"+(founder?"?view=founder":""),{cache:"no-store",credentials:"same-origin",...(data?{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(data)}:{})});
 if(response.status===404)return null;
 const result=await response.json() as ApiResult;
 if(!response.ok)throw new Error(result.error||"Payout onboarding unavailable.");
 return result;
}
export default function AgentPayoutSetup({founder=false}:{founder?:boolean}){
 const [records,setRecords]=useState<Req[]|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const [name,setName]=useState(""),[bank,setBank]=useState(""),[lastFour,setLastFour]=useState(""),[consent,setConsent]=useState(false);
 const [selected,setSelected]=useState(""),[code,setCode]=useState(""),[reference,setReference]=useState(""),[reviewed,setReviewed]=useState(false);
 async function refresh(){const r=await api(founder);setRecords(r?(founder?(r.requests??[]):r.request?[r.request]:[]):null);}
 useEffect(()=>{void refresh().catch(()=>setRecords(null));},[founder]);
 async function action(data:object){if(busy)return;setBusy(true);setError("");try{await api(founder,data);setName("");setBank("");setLastFour("");setConsent(false);setSelected("");setCode("");setReference("");setReviewed(false);await refresh();}catch(e){setError(e instanceof Error?e.message:"Unable to confirm this change.");}finally{setBusy(false);}}
 if(records===null)return null;
 return <div className="task-fields" aria-busy={busy}><h3>Agent payout account</h3>
 {error&&<p role="alert">{error}</p>}
 {founder?<><p>Review the agent’s verified identity and bank details privately in the Emorva Paystack dashboard. Create the subaccount there only after independent KYC and settlement approval. No account is created by this form.</p>
 {!records.length&&<p>No payout requests awaiting verification.</p>}
 {records.map(r=><article className="desk-entry" key={r.id}><div><strong>{r.beneficiary_name}</strong><small>Agent {r.agent_id} · {r.bank_name} ending {r.last_four}</small><small>{r.subaccount?"Verified binding: "+r.subaccount:"Awaiting verified Paystack subaccount"}</small></div>
 <button className="founder-light-action" type="button" disabled={busy} onClick={()=>{setSelected(r.id);setReviewed(false);setCode("");setReference("");}}>{r.subaccount?"Review binding":"Review request"}</button>
 {selected===r.id&&<form onSubmit={e=>{e.preventDefault();void action(r.subaccount?{action:"revoke",requestId:r.id,reviewed}:{action:"bind",requestId:r.id,subaccount:code,approvalReference:reference,reviewed});}}>
 {!r.subaccount&&<><label>Paystack subaccount code<input required value={code} onChange={e=>setCode(e.target.value)} autoComplete="off"/></label><label>Private KYC review case reference<input required value={reference} onChange={e=>setReference(e.target.value)} maxLength={100} autoComplete="off"/></label></>}
 <label><input type="checkbox" required checked={reviewed} onChange={e=>setReviewed(e.target.checked)}/>{r.subaccount?"Confirm revocation blocks future payment allocation.":"I independently reviewed the verified beneficiary identity, bank account, and provider settlement approval."}</label>
 <button type="submit" className="desk-primary" disabled={!reviewed||busy}>{r.subaccount?"Revoke binding":"Verify and bind"}</button></form>}</article>)}</>:records.length?<><p>{records[0].bank_name} ending {records[0].last_four} · {records[0].subaccount?"Verified binding":"Awaiting private review"}</p><button type="button" className="founder-light-action" disabled={busy} onClick={()=>{if(window.confirm("Withdraw payout consent? New payments will be unavailable until your new request is verified."))void action({action:"withdraw"});}}>Withdraw payout consent</button></>:<form onSubmit={e=>{e.preventDefault();void action({action:"request",beneficiaryName:name,bankName:bank,lastFour,consent});}}>
 <p>Submit the exact legal beneficiary name and bank name used for your provider account. Do not enter your full account number here. A private identity and bank verification is required before receiving allocations.</p>
 <label>Legal beneficiary name<input required value={name} onChange={e=>setName(e.target.value)} maxLength={120} autoComplete="off"/></label>
 <label>Bank name<input required value={bank} onChange={e=>setBank(e.target.value)} maxLength={120} autoComplete="off"/></label>
 <label>Last four account digits<input required pattern="[0-9]{4}" maxLength={4} inputMode="numeric" autoComplete="off" value={lastFour} onChange={e=>setLastFour(e.target.value)}/></label>
 <label><input type="checkbox" required checked={consent} onChange={e=>setConsent(e.target.checked)}/>I consent to private review and matching of these details against my Paystack payout account for Emorva agent payments.</label>
 <button type="submit" className="desk-primary" disabled={busy||!consent}>Submit for review</button>
 </form>}
 </div>;
}
