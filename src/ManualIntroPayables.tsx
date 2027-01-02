import {useEffect,useState,type FormEvent} from "react";
import {ExperienceError,readAccountJson} from "./ExperienceState";
type Payable={reference:string;agentId:string;agentName:string;amountMinor:number;collectedMinor:number;platformGrossMinor:number;providerFeesMinor:number;providerTransactionId:string;state:"owed"|"held"|"settled_recorded"|"settled_review";transferReference?:string};
type Data={collected:{orderCount:number;grossMinor:number;platformGrossMinor:number;providerFeesMinor:number;platformAfterFeesMinor:number};orders:{reference:string;state:string;amountMinor:number;providerTransactionId?:string;reviewReason?:string}[];payables:Payable[];totals:{owedMinor:number;heldMinor:number;settledMinor:number;settledReviewMinor:number}};
const money=(n:number)=>new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN"}).format(n/100);
const path="/api/manual-intro-payables";
export default function ManualIntroPayables(){
 const [hidden,setHidden]=useState(false);
 const [data,setData]=useState<Data|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 const [selection,select]=useState<Payable|null>(null),[reference,setReference]=useState(""),[settled,setSettled]=useState(false),[confirmed,setConfirmed]=useState(false);
 async function reload(){try{setData(await readAccountJson<Data>(path,{cache:"no-store"}));setError("")}catch(e){if(e instanceof ExperienceError&&e.status===404)setHidden(true);else setError("Manual payout ledger is unavailable.")}}
 useEffect(()=>{void reload()},[]);
 async function submit(e:FormEvent){
  e.preventDefault();if(!selection||!settled||!confirmed||busy)return;setBusy(true);setError("");
  try{await readAccountJson(path,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({reference:selection.reference,agentId:selection.agentId,amountMinor:selection.amountMinor,transferReference:reference,confirmed,providerSettled:settled})});select(null);await reload()}catch{setError("Settlement record could not be confirmed. Refresh; do not transfer twice.")}finally{setBusy(false)}
 }
 const labels={owed:"Owed · awaiting settlement",held:"Held · review payment",settled_recorded:"External payout recorded",settled_review:"Paid out · refund/dispute review"};
 if(hidden)return null;
 return <section className="desk-panel" aria-label="Manual agent payables"><h3>Manual agent payables</h3><p>Verified introduction charges only. Agent shares are liabilities, not Emorva revenue. Confirm the merchant funds settled before paying an agent. This desk records already completed external transfers; it never sends money.</p>
 <button onClick={()=>void reload()} disabled={busy}>Refresh ledger</button>{error&&<p role="alert">{error}</p>}{data&&<>
 <p>Owed: <strong>{money(data.totals.owedMinor)}</strong> · Held: {money(data.totals.heldMinor)} · External settlements recorded: {money(data.totals.settledMinor)} · Settled under review: {money(data.totals.settledReviewMinor)}</p>
 <div><h4>Verified released orders (each counted once)</h4><p>{data.collected.orderCount} orders · Customer gross {money(data.collected.grossMinor)} · Platform gross {money(data.collected.platformGrossMinor)} · Provider fees {money(data.collected.providerFeesMinor)} · Platform after provider fees {money(data.collected.platformAfterFeesMinor)}.</p><small>Not a bank settlement or net profit. Excludes held and unreleased orders; other expenses are not included.</small></div>
 {data.payables.length===0?<p>No verified manual payables yet.</p>:<ul>{data.payables.map(p=><li key={p.reference+":"+p.agentId}><strong>{p.agentName} · {money(p.amountMinor)}</strong><p>{labels[p.state]}</p><small>Order {p.reference} · provider transaction {p.providerTransactionId}</small>{p.transferReference&&<p>External reference: {p.transferReference}</p>}{p.state==="owed"&&<button onClick={()=>{select(p);setReference("");setSettled(false);setConfirmed(false)}} disabled={busy}>Record completed payout</button>}</li>)}</ul>}
 <small>Showing up to 100 payables; totals include all records.</small>{data.orders.length>0&&<details><summary>Unreleased orders requiring reconciliation ({data.orders.length})</summary><p>These are not recognized as income or included in payables. Verify payment with Paystack; never initialize another payment for an unresolved order.</p><ul>{data.orders.map(o=><li key={o.reference}>{o.reference} · {money(o.amountMinor)} · {o.state}{o.reviewReason?" · "+o.reviewReason:""}</li>)}</ul></details>}</>}
 {selection&&<form onSubmit={submit}><h4>Record payout to {selection.agentName}: {money(selection.amountMinor)}</h4><label>External transfer reference<input required value={reference} minLength={6} maxLength={120} onChange={e=>setReference(e.target.value)}/></label><label><input type="checkbox" required checked={settled} onChange={e=>setSettled(e.target.checked)}/>I checked that the merchant settlement is available.</label><label><input type="checkbox" required checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>I verified this exact external transfer was completed for this agent and amount.</label><button disabled={!settled||!confirmed||busy}>Record settlement</button><button type="button" onClick={()=>select(null)} disabled={busy}>Cancel</button></form>}
 </section>
}
