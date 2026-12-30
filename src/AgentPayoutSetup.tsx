import {useEffect,useRef,useState} from "react";
import {ExperienceError,Notice,readAccountJson,useOnline} from "./ExperienceState";
import {emailSigninHref} from "../shared/app-navigation";
type Req={id:string;agent_id:string;beneficiary_name:string;bank_name:string;last_four:string;subaccount:string|null;verified_at:string|null;provisioning_state?:"creating"|"candidate"|"review";candidate_subaccount?:string|null};
type Resolved={bankCode:string;bankName:string;accountName:string;lastFour:string};
type ApiResult={error?:string;requests?:Req[];request?:Req|null;provisioning?:boolean;banks?:{code:string;name:string}[];resolved?:Resolved};
async function api(founder:boolean,data?:object,bankList=false):Promise<ApiResult>{
 return readAccountJson<ApiResult>("/api/agent-payout"+(founder?"?view=founder":bankList?"?view=banks":""),{cache:"no-store",credentials:"same-origin",...(data?{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(data)}:{})},data?35000:15000);
}
export default function AgentPayoutSetup({founder=false}:{founder?:boolean}){
 const [filter,findBank]=useState("");
 const [records,setRecords]=useState<Req[]|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const [provisioning,setProvisioning]=useState(false),[banks,setBanks]=useState<{code:string;name:string}[]>([]),[bankCode,setBankCode]=useState(""),[number,setNumber]=useState(""),[resolved,setResolved]=useState<Resolved|null>(null);
 const [name,setName]=useState(""),[bank,setBank]=useState(""),[lastFour,setLastFour]=useState(""),[consent,setConsent]=useState(false);
 const [selected,setSelected]=useState(""),[code,setCode]=useState(""),[reference,setReference]=useState(""),[reviewed,setReviewed]=useState(false);
 const [loadError,setLoadError]=useState<unknown>(null),[loading,setLoading]=useState(true),[needsStatusCheck,setNeedsStatusCheck]=useState(false);
 const writeLock=useRef(false),online=useOnline();
 async function refresh(){
  setLoading(true);setLoadError(null);
  try{
   const r=await api(founder);
   setRecords(founder?(r.requests??[]):r.request?[r.request]:[]);
   setProvisioning(r.provisioning===true);
   if(!founder&&r.provisioning&&!r.request){const b=await api(false,undefined,true);if(!b.banks?.length)throw new Error("No banks could be loaded.");setBanks(b.banks);}
   setNeedsStatusCheck(false);return true;
  }catch(e){setLoadError(e);return false;}finally{setLoading(false);}
 }
 useEffect(()=>{void refresh();},[founder]);
 async function action(data:object){
  if(writeLock.current||busy||needsStatusCheck||!online)return;
  writeLock.current=true;setBusy(true);setError("");
  try{
   const r=await api(founder,data);
   if(data&&"action" in data&&data.action==="provision"&&!r.request)throw Error("Payout account could not be confirmed.");
   setName("");setBank("");setLastFour("");setNumber("");setBankCode("");setResolved(null);setConsent(false);setSelected("");setCode("");setReference("");setReviewed(false);
   if(!await refresh())setNeedsStatusCheck(true);
  }catch(e){setError(e instanceof Error?e.message:"Unable to confirm this change.");setNeedsStatusCheck(true);await refresh();}
  finally{setBusy(false);writeLock.current=false;}
 }
 async function resolve(){
  if(writeLock.current||busy||needsStatusCheck||!online||!consent||!bankCode||number.length!==10)return;
  writeLock.current=true;setBusy(true);setError("");setResolved(null);
  try{const r=await api(false,{action:"resolve",bankCode,accountNumber:number,consent});if(!r.resolved)throw Error("Bank account could not be confirmed.");setResolved(r.resolved);}
  catch(e){setError(e instanceof Error?e.message:"Bank verification failed.");}
  finally{setBusy(false);writeLock.current=false;}
 }
 if(loading&&(records===null||(!founder&&provisioning&&!records.length&&!banks.length)))return <Notice kind="loading" title="Loading payout settings…"/>;
 if(loadError||records===null)return <div className="task-fields"><Notice kind="error" title="Couldn’t load payout settings" detail={loadError instanceof Error?loadError.message:"Try again in a moment."} onRetry={()=>void refresh()} retryLabel="Refresh payout settings" disabled={!online||loading||busy}/>
 {loadError instanceof ExperienceError&&loadError.status===401&&<a className="desk-primary" href={emailSigninHref(founder?"/founder":"/app/credits?from=agent#agent-payout",founder?"founder":undefined)}>Sign in again</a>}</div>;
 return <div className="task-fields" aria-busy={busy||loading}>{founder&&<h3>Agent payout accounts</h3>}{!founder&&<details><summary>Watch the payout guide</summary><iframe title="Agent payout setup walkthrough" width="320" height="693" loading="lazy" className="payout-guide" srcDoc={'<!doctype html><html lang="en"><link rel="stylesheet" href="/payout-guide.css"><body marginwidth="0" marginheight="0"><video width="100%" height="100%" playsinline controls preload="metadata" src="/agent-payout.webm"></video></body></html>'}/><a className="app-back-link" href="/agent-payout.webm">Open video separately</a></details>}
 {error&&<Notice kind="error" title={error}/>}
 {needsStatusCheck&&<Notice kind="info" title="Refresh your payout status before trying again." onRetry={()=>void refresh()} disabled={busy||loading||!online}/>}
 {founder?<><p>Review the agent’s identity and bank account in Paystack, then verify their submitted payout account here.</p>
 {!records.length&&<p>No payout requests awaiting verification.</p>}
 {records.map(r=><article className="desk-entry" key={r.id}><div><strong>{r.beneficiary_name}</strong><small>Agent {r.agent_id} · {r.bank_name} ending {r.last_four}</small><small>{r.subaccount?"Verified binding: "+r.subaccount:r.candidate_subaccount?"Provider subaccount created: "+r.candidate_subaccount:r.provisioning_state==="review"?"Provider result requires reconciliation":"Awaiting verified Paystack subaccount"}</small></div>
 <button className="founder-light-action" type="button" disabled={busy} onClick={()=>{setSelected(r.id);setReviewed(false);setCode(r.candidate_subaccount??"");setReference("");}}>{r.subaccount?"Review binding":"Review request"}</button>
 {selected===r.id&&<form onSubmit={e=>{e.preventDefault();void action(r.subaccount?{action:"revoke",requestId:r.id,reviewed}:{action:"bind",requestId:r.id,subaccount:code,approvalReference:reference,reviewed});}}>
 {!r.subaccount&&<><label>Paystack subaccount code<input required value={code} onChange={e=>setCode(e.target.value)} autoComplete="off"/></label><label>Private KYC review case reference<input required value={reference} onChange={e=>setReference(e.target.value)} maxLength={100} autoComplete="off"/></label></>}
 <label><input type="checkbox" required checked={reviewed} onChange={e=>setReviewed(e.target.checked)}/>{r.subaccount?"Confirm revocation blocks future payment allocation.":"I independently reviewed the verified beneficiary identity, bank account, and provider settlement approval."}</label>
 <button type="submit" className="desk-primary" disabled={!reviewed||busy||loading||needsStatusCheck||!online}>{r.subaccount?"Revoke binding":"Verify and bind"}</button></form>}</article>)}</>:records.length?<><p>{records[0].bank_name} ending {records[0].last_four} · {records[0].subaccount?"Payout account verified":records[0].provisioning_state==="candidate"?"Submitted for review":records[0].provisioning_state==="review"?"Payout account under review":"Verification pending"}</p><button type="button" className="founder-light-action" disabled={busy} onClick={()=>{if(window.confirm("Withdraw payout consent? New payments will be unavailable until your new request is verified."))void action({action:"withdraw"});}}>Withdraw payout consent</button></>:provisioning?<form onSubmit={e=>{e.preventDefault();if(!resolved){void resolve();return;}void action({action:"provision",bankCode,accountNumber:number,accountName:resolved.accountName,confirmed:true,consent});}}>
 <p>Use an account in your name. Payouts begin after approval.</p>
 <label>Find your bank<input type="search" disabled={busy||loading} placeholder="Type a bank name" value={filter} onChange={e=>{findBank(e.target.value);setResolved(null);setBankCode("")}}/></label>
 {filter&&!banks.some(b=>b.name.toLowerCase().includes(filter.trim().toLowerCase()))&&<p role="status">No matching bank. Try a shorter name.</p>}
 <label>Bank<select required value={bankCode} disabled={busy} onChange={e=>{setBankCode(e.target.value);setResolved(null);}}><option value="">Choose your bank</option>{banks.filter(b=>b.name.toLowerCase().includes(filter.trim().toLowerCase())).map(b=><option key={b.code} value={b.code}>{b.name}</option>)}</select></label>
 <label>Account number<input required placeholder="10 digits" pattern="[0-9]{10}" inputMode="numeric" autoComplete="off" maxLength={10} value={number} disabled={busy} onChange={e=>{setNumber(e.target.value.replace(/[^0-9]/g,""));setResolved(null);}}/></label>
 <label><input type="checkbox" required disabled={busy||loading} checked={consent} onChange={e=>{setConsent(e.target.checked);if(!e.target.checked)setResolved(null);}}/>I agree to share my bank details with Paystack to verify and set up my payout account.</label>
 {resolved&&<p role="status"><strong>{resolved.accountName}</strong> · {resolved.bankName} ending {resolved.lastFour}. Confirm only if the name matches your account.</p>}
 <button type="submit" className="desk-primary" disabled={busy||loading||needsStatusCheck||!online||!consent||!bankCode||number.length!==10}>{busy?"Working…":resolved?"Confirm payout account":"Verify account name"}</button>
 </form>:<form onSubmit={e=>{e.preventDefault();void action({action:"request",beneficiaryName:name,bankName:bank,lastFour,consent});}}>
 <p>Submit the exact legal beneficiary name and bank name used for your provider account. Do not enter your full account number here. A private identity and bank verification is required before receiving allocations.</p>
 <label>Legal beneficiary name<input required value={name} onChange={e=>setName(e.target.value)} maxLength={120} autoComplete="off"/></label>
 <label>Bank name<input required value={bank} onChange={e=>setBank(e.target.value)} maxLength={120} autoComplete="off"/></label>
 <label>Last four account digits<input required pattern="[0-9]{4}" maxLength={4} inputMode="numeric" autoComplete="off" value={lastFour} onChange={e=>setLastFour(e.target.value)}/></label>
 <label><input type="checkbox" required checked={consent} onChange={e=>setConsent(e.target.checked)}/>I consent to private review and matching of these details against my Paystack payout account for Emorva agent payments.</label>
 <button type="submit" className="desk-primary" disabled={busy||loading||needsStatusCheck||!online||!consent}>Submit for review</button>
 </form>}
 </div>;
}
