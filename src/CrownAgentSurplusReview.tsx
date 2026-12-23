import {useEffect,useState} from "react";
import {readAccountJson} from "./ExperienceState";
type ReviewOrder={reference:string;state:string;amountMinor:number;provider:string;providerReference:string|null};
type View={round:string;rulesDigest:string;rulesContent:string;sourceDigest:string;orders:ReviewOrder[];previous:null|{id:string;stale:boolean;status:string}};
type Result={status:string;reasons:string[];totals:Record<string,number|null>;allocations:{alias:string;qualifying:number;rewardMinor:number}[];payable:false;id:string};
const money=(n:number)=>"₦"+(n/100).toLocaleString("en-NG",{minimumFractionDigits:2,maximumFractionDigits:2});
const labels:Record<string,string>={grossMinor:"Reconciled gross",refundMinor:"Refunds",feeMinor:"Provider fees",prizeMinor:"Fixed organizer prize",directCostsMinor:"Documented direct costs",disputeReserveMinor:"Dispute reserve",surplusMinor:"Campaign surplus",positiveSurplusMinor:"Positive surplus",poolMinor:"Shared 15% pool",qualifiedEntrants:"Qualified entrants",unallocatedMinor:"Unallocated pool"};
export default function CrownAgentSurplusReview({round}:{round:string}){
 const [data,setData]=useState<View|null>(null),[draft,setDraft]=useState(""),[result,setResult]=useState<Result|null>(null),[note,setNote]=useState(""),[busy,setBusy]=useState(false);
 const path="/api/crown-agent-surplus";
 const load=async()=>{
  setBusy(true);setResult(null);setData(null);setNote("");
  try{
   const value=await readAccountJson<View>(path+"?round="+encodeURIComponent(round));
   setData(value);
   setDraft(JSON.stringify({round:value.round,rulesDigest:value.rulesDigest,sourceDigest:value.sourceDigest,ownerReviewed:false,
    threshold:null,prizeMinor:null,reserveMinor:null,policyEvidence:"",prizeEvidence:"",reserveEvidence:"",costsEvidence:"",finalizationEvidence:"",
    costsComplete:false,directCosts:[],orders:value.orders.map(order=>({reference:order.reference,grossMinor:null,refundMinor:null,feeMinor:null,
     paymentEvidence:"",feeEvidence:"",refundEvidence:"",supporterReview:"unverified",reviewEvidence:""}))},null,2));
  }catch(error){setNote(error instanceof Error?error.message:"Reward review unavailable.")}
  finally{setBusy(false)}
 };
 useEffect(()=>{setData(null);setDraft("");setResult(null);setNote("")},[round]);
 const save=async()=>{
  setBusy(true);setResult(null);setNote("");
  try{
   const payload=JSON.parse(draft);
   const value=await readAccountJson<Result>(path,{method:"POST",headers:{"content-type":"application/json"},
    body:JSON.stringify(payload)},20000);
   if(value.payable!==false)throw Error("Unexpected review result.");
   setResult(value);
  }catch(error){setNote(error instanceof Error?error.message:"Couldn’t save review.")}
  finally{setBusy(false)}
 };
 return <section>
  <h3>Private campaign surplus review</h3>
  <p>One shared 15% pool, after reconciled fees, refunds, the fixed prize, direct costs and dispute reserve. No payout is available here.</p>
  <button type="button" className="member-secondary" disabled={busy} onClick={()=>void load()}>{data?"Refresh campaign review":"Load campaign review"}</button>
  {note&&<p role="status">{note}</p>}
  {data&&<>
    {data.previous&&<p>Last saved review: {data.previous.status}. {data.previous.stale?"New campaign evidence or consent changes require a fresh review.":"Revalidate all evidence before any future reward process."}</p>}
    <details><summary>Published campaign rules</summary><p style={{whiteSpace:"pre-wrap"}}>{data.rulesContent}</p></details>
    <details><summary>Campaign order references ({data.orders.length})</summary>
      {data.orders.map(o=><p key={o.reference}>{o.reference} · {o.state} · {money(o.amountMinor)} · {o.providerReference||"No provider reference"}</p>)}
    </details>
    <p><strong>Review file.</strong> Enter all amounts in integer kobo, with unique opaque financial evidence references, not bank statements, names, account numbers or private details. Direct cost categories: advertising, event_operations, verification, support or other_direct. For each order record the reconciled gross, refund and fee, together with a reviewed supporter result. A missing, unverified, suspicious or self-funded order prevents a proposed allocation. Confirm both the owner review and complete reconciliation only when these checks are done.</p>
    <label>Private reconciliation details<textarea rows={13} value={draft} onChange={e=>setDraft(e.target.value)} disabled={busy} spellCheck={false}/></label>
    <button type="button" className="member-secondary" disabled={busy||!draft} onClick={()=>void save()}>Save nonpayable review</button>
  </>}
  {result&&<section aria-label="Reward review result">
    <h4>{result.status==="provisional"?"Provisional allocation, not payable":result.status==="review"?"Held for review":result.status==="no_surplus"?"No positive surplus":"No proven qualifying entrants"}</h4>
    {result.reasons.length>0&&<p>{result.reasons.map(x=>x.replace(/_/g," ")).join("; ")}</p>}
    <dl>{Object.entries(result.totals).map(([key,value])=><div key={key}><dt>{labels[key]||key}</dt><dd>{value===null?"Under review":key==="qualifiedEntrants"?String(value):money(value)}</dd></div>)}</dl>
    {result.allocations.length>0&&<ul>{result.allocations.map(row=><li key={row.alias}>{row.alias}: {row.qualifying} qualifying entrant{row.qualifying===1?"":"s"} · {money(row.rewardMinor)}</li>)}</ul>}
    <p>Review reference: {result.id}. This is a private calculation, not a payment or authorization to pay.</p>
  </section>}
 </section>;
}
