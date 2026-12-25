import {useEffect,useState} from "react";
type Req={id:string;agent_id:string;beneficiary_name:string;bank_name:string;last_four:string;subaccount:string|null;verified_at:string|null;provisioning_state?:"creating"|"candidate"|"review";candidate_subaccount?:string|null};
type Resolved={bankCode:string;bankName:string;accountName:string;lastFour:string};
type ApiResult={error?:string;requests?:Req[];request?:Req|null;provisioning?:boolean;banks?:{code:string;name:string}[];resolved?:Resolved};
async function api(founder:boolean,data?:object,bankList=false):Promise<ApiResult|null>{
 const response=await fetch("/api/agent-payout"+(founder?"?view=founder":bankList?"?view=banks":""),{cache:"no-store",credentials:"same-origin",...(data?{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(data)}:{})});
 if(response.status===404)return null;
 const result=await response.json() as ApiResult;
 if(!response.ok)throw new Error(result.error||"Payout onboarding unavailable.");
 return result;
}
export default function AgentPayoutSetup({founder=false}:{founder?:boolean}){
 const [records,setRecords]=useState<Req[]|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const [provisioning,setProvisioning]=useState(false),[banks,setBanks]=useState<{code:string;name:string}[]>([]),[bankCode,setBankCode]=useState(""),[number,setNumber]=useState(""),[resolved,setResolved]=useState<Resolved|null>(null);
 const [name,setName]=useState(""),[bank,setBank]=useState(""),[lastFour,setLastFour]=useState(""),[consent,setConsent]=useState(false);
 const [selected,setSelected]=useState(""),[code,setCode]=useState(""),[reference,setReference]=useState(""),[reviewed,setReviewed]=useState(false);
 async function refresh(){const r=await api(founder);setRecords(r?(founder?(r.requests??[]):r.request?[r.request]:[]):null);setProvisioning(r?.provisioning===true);if(!founder&&r?.provisioning&&!r.request){const b=await api(false,undefined,true);setBanks(b?.banks??[]);}}
 useEffect(()=>{void refresh().catch(()=>setRecords(null));},[founder]);
 async function action(data:object){if(busy)return;setBusy(true);setError("");try{await api(founder,data);setName("");setBank("");setLastFour("");setNumber("");setBankCode("");setResolved(null);setConsent(false);setSelected("");setCode("");setReference("");setReviewed(false);await refresh();}catch(e){setError(e instanceof Error?e.message:"Unable to confirm this change.");}finally{setBusy(false);}}
 async function resolve(){if(busy||!consent||!bankCode||number.length!==10)return;setBusy(true);setError("");try{const r=await api(false,{action:"resolve",bankCode,accountNumber:number,consent});if(!r?.resolved)throw Error("Bank account could not be confirmed.");setResolved(r.resolved);}catch(e){setError(e instanceof Error?e.message:"Bank verification failed.");}finally{setBusy(false);}}
 if(records===null)return founder?null:<p role="status">Loading payout settings. If this takes longer, refresh your account.</p>;
 return <div className="task-fields" aria-busy={busy}><h3>{founder?"Agent payout accounts":"Bank account"}</h3>
 {error&&<p role="alert">{error}</p>}
 {founder?<><p>Review the agent’s verified identity and bank details privately in the Emorva Paystack dashboard. Create the subaccount there only after independent KYC and settlement approval. No account is created by this form.</p>
 {!records.length&&<p>No payout requests awaiting verification.</p>}
 {records.map(r=><article className="desk-entry" key={r.id}><div><strong>{r.beneficiary_name}</strong><small>Agent {r.agent_id} · {r.bank_name} ending {r.last_four}</small><small>{r.subaccount?"Verified binding: "+r.subaccount:r.candidate_subaccount?"Provider subaccount created: "+r.candidate_subaccount:r.provisioning_state==="review"?"Provider result requires reconciliation":"Awaiting verified Paystack subaccount"}</small></div>
 <button className="founder-light-action" type="button" disabled={busy} onClick={()=>{setSelected(r.id);setReviewed(false);setCode(r.candidate_subaccount??"");setReference("");}}>{r.subaccount?"Review binding":"Review request"}</button>
 {selected===r.id&&<form onSubmit={e=>{e.preventDefault();void action(r.subaccount?{action:"revoke",requestId:r.id,reviewed}:{action:"bind",requestId:r.id,subaccount:code,approvalReference:reference,reviewed});}}>
 {!r.subaccount&&<><label>Paystack subaccount code<input required value={code} onChange={e=>setCode(e.target.value)} autoComplete="off"/></label><label>Private KYC review case reference<input required value={reference} onChange={e=>setReference(e.target.value)} maxLength={100} autoComplete="off"/></label></>}
 <label><input type="checkbox" required checked={reviewed} onChange={e=>setReviewed(e.target.checked)}/>{r.subaccount?"Confirm revocation blocks future payment allocation.":"I independently reviewed the verified beneficiary identity, bank account, and provider settlement approval."}</label>
 <button type="submit" className="desk-primary" disabled={!reviewed||busy}>{r.subaccount?"Revoke binding":"Verify and bind"}</button></form>}</article>)}</>:records.length?<><p>{records[0].bank_name} ending {records[0].last_four} · {records[0].subaccount?"Payout account verified":records[0].provisioning_state==="candidate"?"Payout account submitted; verification pending":records[0].provisioning_state==="review"?"Payout account under review":"Verification pending"}</p><button type="button" className="founder-light-action" disabled={busy} onClick={()=>{if(window.confirm("Withdraw payout consent? New payments will be unavailable until your new request is verified."))void action({action:"withdraw"});}}>Withdraw payout consent</button></>:provisioning?<form onSubmit={e=>{e.preventDefault();if(!resolved){void resolve();return;}void action({action:"provision",bankCode,accountNumber:number,accountName:resolved.accountName,confirmed:true,consent});}}>
 <p>Set up your bank account for automatic payouts. Your account must be verified before payouts begin.</p>
 <label>Bank<select required value={bankCode} disabled={busy} onChange={e=>{setBankCode(e.target.value);setResolved(null);}}><option value="">Choose your bank</option>{banks.map(b=><option key={b.code} value={b.code}>{b.name}</option>)}</select></label>
 <label>Account number<input required pattern="[0-9]{10}" inputMode="numeric" autoComplete="off" maxLength={10} value={number} disabled={busy} onChange={e=>{setNumber(e.target.value.replace(/[^0-9]/g,""));setResolved(null);}}/></label>
 <label><input type="checkbox" required checked={consent} onChange={e=>{setConsent(e.target.checked);if(!e.target.checked)setResolved(null);}}/>I consent to sending my bank details to Paystack to verify and create my payout subaccount.</label>
 {resolved&&<p role="status"><strong>{resolved.accountName}</strong> · {resolved.bankName} ending {resolved.lastFour}. Confirm this is your account before creating.</p>}
 <button type="submit" className="desk-primary" disabled={busy||!consent||!bankCode||number.length!==10}>{busy?"Working…":resolved?"Confirm payout account":"Verify account name"}</button>
 </form>:<form onSubmit={e=>{e.preventDefault();void action({action:"request",beneficiaryName:name,bankName:bank,lastFour,consent});}}>
 <p>Submit the exact legal beneficiary name and bank name used for your provider account. Do not enter your full account number here. A private identity and bank verification is required before receiving allocations.</p>
 <label>Legal beneficiary name<input required value={name} onChange={e=>setName(e.target.value)} maxLength={120} autoComplete="off"/></label>
 <label>Bank name<input required value={bank} onChange={e=>setBank(e.target.value)} maxLength={120} autoComplete="off"/></label>
 <label>Last four account digits<input required pattern="[0-9]{4}" maxLength={4} inputMode="numeric" autoComplete="off" value={lastFour} onChange={e=>setLastFour(e.target.value)}/></label>
 <label><input type="checkbox" required checked={consent} onChange={e=>setConsent(e.target.checked)}/>I consent to private review and matching of these details against my Paystack payout account for Emorva agent payments.</label>
 <button type="submit" className="desk-primary" disabled={busy||!consent}>Submit for review</button>
 </form>}
 </div>;
}
