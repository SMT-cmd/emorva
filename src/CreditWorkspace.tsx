import {useEffect,useRef,useState,type FormEvent} from "react";
import {ExperienceError,NetworkNotice,Notice,readAccountJson,useOnline} from "./ExperienceState";
import "./connection-desk.css";

type Agent={id:string;name:string};
type TopUp={id:string;units:number;state:"requested"|"fulfilled"|"cancelled";receiptId:string|null};
type Charge={state:"charged"|"credits_restored"|"needs_review";receipt:{id:string;units:number;chargedAt:string}};
type Workspace={
 application:{name:string;state:"pending"|"approved"|"declined"}|null;
 currentAgent:{referralCode:string;stock:number}|null;
 selected:{id:string;name:string|null;active:number}|null;
 agents:Agent[];balance:number;requests:TopUp[];queue:TopUp[];canTopUp:boolean;canFulfil:boolean;
};
const path="/api/credits";
const read=()=>readAccountJson<Workspace>(path,{cache:"no-store"});
const description={requested:"Awaiting fulfilment",fulfilled:"Fulfilled",cancelled:"Cancelled"};
const credits=(n:number)=>n.toLocaleString()+" credits";
function TopUpSummary({item}:{item:TopUp}){
 return <div><strong>{credits(item.units)}</strong><small>{description[item.state]}</small>
  {item.receiptId&&<small>Receipt <code style={{overflowWrap:"anywhere"}}>{item.receiptId}</code></small>}
 </div>;
}

export default function CreditWorkspace(){
 const online=useOnline();
 const [data,setData]=useState<Workspace|null>(null),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false);
 const [error,setError]=useState<Error|null>(null),[notice,setNotice]=useState("");
 const [charges,setCharges]=useState<Charge[]|null>(null);
 const [chargeError,setChargeError]=useState("");
 const [chargeLoading,setChargeLoading]=useState(false);
 const [agent,setAgent]=useState(""),[name,setName]=useState(""),[units,setUnits]=useState("");
 const [referral,setReferral]=useState(()=>new URLSearchParams(window.location.search).get("ref")||"");
 const [selected,setSelected]=useState<TopUp|null>(null),[reference,setReference]=useState(""),[reviewed,setReviewed]=useState(false);
 const requestAttempt=useRef<{id:string;units:number}|null>(null);
 useEffect(()=>{
  let active=true;
  void read().then(workspace=>{if(active)setData(workspace);})
   .catch(error=>{if(active)setError(error);}).finally(()=>{if(active)setLoading(false);});
  return ()=>{active=false;};
 },[]);
 async function loadCharges(){
  if(!online||chargeLoading)return;
  setChargeLoading(true);setChargeError("");
  try{
   const history=await readAccountJson<{items:Charge[]}>("/api/connection-receipt?history=1",{cache:"no-store"});
   setCharges(history.items);
  }catch(error){setChargeError(error instanceof Error?error.message:"Receipts could not be loaded.");}
  finally{setChargeLoading(false);}
 }
 async function refresh(){
  setLoading(true);setError(null);
  try{setData(await read());}
  catch(error){setError(error as Error);}
  finally{setLoading(false);}
 }
 async function submit(body:object,feedback:string){
  if(busy||!online)return false;
  setBusy(true);setError(null);setNotice("");
  try{
   await readAccountJson(path,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});
   setNotice(feedback);
   try{setData(await read());}catch(error){setError(error as Error);}
   return true;
  }catch(error){
   setError(error as Error);
   if(error instanceof ExperienceError&&(error.status===401||error.status===403)){
    try{setData(await read());}catch{setData(null);}
   }
   return false;
  }finally{setBusy(false);}
 }
 async function topUp(event:FormEvent){
  event.preventDefault();
  const count=Number(units);
  if(requestAttempt.current?.units!==count)requestAttempt.current={id:crypto.randomUUID(),units:count};
  if(await submit({action:"request",requestId:requestAttempt.current.id,units:count},"Top-up requested.")){
   requestAttempt.current=null;
   setUnits("");
  }
 }
 async function fulfil(event:FormEvent){
  event.preventDefault();
  if(selected&&await submit({action:"fulfil",requestId:selected.id,reference,reviewed},"Top-up fulfilled.")){
   setSelected(null);setReference("");setReviewed(false);
  }
 }
 const locked=busy||!online||loading;
 const open=data?.requests.find(item=>item.state==="requested");
 return <main className="connection-desk">
  <NetworkNotice/>
  <header className="desk-hero"><a href="/app">Back to Member Space</a><h1>Website credits</h1>
   {data?.currentAgent&&<a href="#agent-workspace">Go to agent workspace</a>}
  </header>
  {notice&&<Notice kind="success" title={notice}/>}
  {error&&<Notice kind="error" title={error.message} retryLabel="Refresh workspace" onRetry={()=>void refresh()} disabled={locked}/>}
  {!data&&error instanceof ExperienceError&&error.status===401&&<a href="/app">Sign in to Member Space</a>}
  {loading&&<Notice kind="loading" title="Loading website credits…"/>}
  {data&&<>
   <section className="desk-panel"><h2>Your wallet</h2><p><strong>{credits(data.balance)}</strong> available</p>
    {data.selected?<p>{data.selected.active?"Your agent is "+data.selected.name+".":"Your assigned agent is unavailable."}</p>:<>
     {data.agents.length>0?<form onSubmit={event=>{event.preventDefault();void submit({action:"select",agentId:agent},"Agent selected.");}}>
      <label>Verified agent<select value={agent} onChange={event=>setAgent(event.target.value)} required><option value="">Choose an agent</option>{data.agents.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <button className="desk-primary" disabled={locked}>Select agent</button>
     </form>:<Notice kind="empty" title="No agents are available."/>}
     <form onSubmit={event=>{event.preventDefault();void submit({action:"select",referralCode:referral.trim()},"Referral accepted.");}}>
      <label>Referral code<input value={referral} onChange={event=>setReferral(event.target.value)} required maxLength={64} autoComplete="off"/></label>
      <button className="desk-primary" disabled={locked}>Use referral code</button>
     </form>
    </>}
    <h3>Top-ups</h3>
    {data.canTopUp&&data.selected?.active&&!open?<form onSubmit={event=>void topUp(event)}>
      <label>Credit units<input type="number" min={1} max={1000000} step={1} required value={units} onChange={event=>setUnits(event.target.value)}/></label>
      <button className="desk-primary" disabled={locked}>Request top-up</button>
     </form>:!data.canTopUp&&<Notice kind="locked" title="Top-up requests are unavailable."/>}
    {!data.requests.length&&<Notice kind="empty" title="No top-ups yet."/>}
    {data.requests.map(item=><article className="desk-entry" key={item.id}><TopUpSummary item={item}/>
     {item.state==="requested"&&<button type="button" disabled={locked} onClick={()=>void submit({action:"cancel",requestId:item.id},"Top-up cancelled.")}>Cancel request</button>}
    </article>)}
   </section>
   <section className="desk-panel"><h2>Connection receipts</h2>
    <div className="desk-actions"><button type="button" disabled={!online||chargeLoading} onClick={()=>void loadCharges()}>{charges?"Refresh receipts":"Load receipts"}</button></div>
    {chargeLoading&&<p role="status">Loading receipts…</p>}
    {chargeError&&<p role="alert">{chargeError}</p>}
    {charges?.length===0&&<p role="status">No connection charges yet.</p>}
    {charges?.map(({state,receipt})=><article className="desk-entry" key={receipt.id}>
     <div><strong>{credits(receipt.units)}</strong><small>{state==="charged"?"Charged":state==="credits_restored"?"Credits restored":"Needs review"}</small>
      <small>Receipt <code style={{overflowWrap:"anywhere"}}>{receipt.id}</code></small></div>
    </article>)}
   </section>
   <section className="desk-panel" id="agent-workspace"><h2>Agent workspace</h2>
    {!data.application?<form onSubmit={event=>{event.preventDefault();void submit({action:"apply",name},"Application submitted.");}}>
     <label>Agent display name<input value={name} onChange={event=>setName(event.target.value)} minLength={2} maxLength={60} required/></label>
     <button className="desk-primary" disabled={locked}>Apply to become an agent</button>
    </form>:!data.currentAgent&&<p>{data.application.state==="pending"?"Your application is awaiting a decision.":data.application.state==="declined"?"Your application was declined.":"Your agent account is unavailable."}</p>}
    {data.currentAgent&&<>
     <p><strong>{credits(data.currentAgent.stock)}</strong> available in your stock</p>
     <p>Referral code <code style={{overflowWrap:"anywhere"}}>{data.currentAgent.referralCode}</code></p>
     <h3>Assigned top-ups</h3>
     {!data.canFulfil&&<Notice kind="locked" title="Top-up fulfilment is unavailable."/>}
     {!data.queue.length&&<Notice kind="empty" title="No assigned requests."/>}
     {data.queue.map(item=><article className="desk-entry" key={item.id}><TopUpSummary item={item}/>
      {item.state==="requested"&&data.canFulfil&&<button type="button" disabled={locked} aria-pressed={selected?.id===item.id} onClick={()=>{setSelected(item);setReference("");setReviewed(false);}}>Review top-up</button>}
     </article>)}
     {selected&&data.canFulfil&&<form aria-label="Confirm top-up" onSubmit={event=>void fulfil(event)}>
      <h3>Fulfil {credits(selected.units)}</h3>
      <label>Verified reference<input value={reference} onChange={event=>setReference(event.target.value)} required pattern="[A-Za-z0-9_\-]+" minLength={3} maxLength={65} autoComplete="off"/></label>
      <label><span><input type="checkbox" checked={reviewed} onChange={event=>setReviewed(event.target.checked)} style={{width:"auto"}}/> I checked the request and its reference.</span></label>
      <div className="desk-actions"><button disabled={locked||!reviewed}>Confirm fulfilment</button><button type="button" disabled={locked} onClick={()=>setSelected(null)}>Cancel review</button></div>
     </form>}
    </>}
   </section>
  </>}
 </main>;
}
