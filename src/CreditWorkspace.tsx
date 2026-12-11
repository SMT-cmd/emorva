import {useEffect,useRef,useState,type FormEvent} from "react";
import {ExperienceError,NetworkNotice,Notice,readAccountJson,useOnline} from "./ExperienceState";
import "./connection-desk.css";
import "./credits-workspace.css";
import {checkoutConnectionReturn,checkoutWalletContext} from "./CheckoutWalletLink";
import {ReferralLink,referralSignin,referralToken} from "./ReferralLink";
import AgentContactFields from "./AgentContactFields";
import {CompactDock,Pager,useWorkspacePage} from "./CompactWorkspace";
import "./compact-workspace.css";

type Agent={id:string;name:string};
type TopUp={id:string;units:number;state:"requested"|"fulfilled"|"cancelled";receiptId:string|null};
type Charge={state:"charged"|"credits_restored"|"needs_review";receipt:{id:string;units:number;chargedAt:string}};
type Workspace={
 application:{name:string;state:"pending"|"approved"|"declined"}|null;
 currentAgent:{referralCode:string;stock:number;directIssue?:boolean;whatsapp?:string|null;telegram?:string|null}|null;
 selected:{id:string;name:string|null;active:number;contacts?:{whatsapp:string|null;telegram:string|null}}|null;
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
 const [checkout]=useState(()=>checkoutWalletContext(window.location.hash));
 const [agent,setAgent]=useState(""),[name,setName]=useState(""),[units,setUnits]=useState(checkout?.suggested??"");
 const [contacts,setContacts]=useState({whatsapp:"",telegram:""});
 const [onboarding]=useState(()=>referralToken(window.location.search));
 const [selected,setSelected]=useState<TopUp|null>(null),[reference,setReference]=useState(""),[reviewed,setReviewed]=useState(false);
 const requestAttempt=useRef<{id:string;units:number}|null>(null);
 useEffect(()=>{
  let active=true;
  void read().then(workspace=>{if(active)setData(workspace);})
   .catch(error=>{
    if(!active)return;
    if(onboarding&&error instanceof ExperienceError&&error.status===401){
     location.replace(referralSignin(onboarding));return;
    }
    setError(error);
   }).finally(()=>{if(active)setLoading(false);});
  return ()=>{active=false;};
 },[onboarding]);
 const whatsapp=data?.currentAgent?.whatsapp??"";
 const telegram=data?.currentAgent?.telegram??"";
 useEffect(()=>{setContacts({whatsapp,telegram});},[whatsapp,telegram]);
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
 const directIssue=Boolean(data?.currentAgent?.directIssue);
 const waitingCount=data?.queue.filter(item=>item.state==="requested").length??0;
 const showAgentFirst=Boolean(data?.currentAgent)&&!checkout;
 const agentLanding=showAgentFirst&&!directIssue;
 const pages=[
  {id:"agent-workspace",label:directIssue?"Fund members":"Top-ups",icon:"people" as const},
  {id:"your-wallet",label:"Wallet",icon:"wallet" as const},
  {id:"credit-receipts",label:"Receipts",icon:"receipt" as const},
  ...(data?.currentAgent?[{id:"agent-sharing",label:"Share",icon:"share" as const}]:[]),
 ];
 const {active,navigate}=useWorkspacePage(pages,showAgentFirst?"agent-workspace":"your-wallet");
 const [queuePage,setQueuePage]=useState(0),[walletPage,setWalletPage]=useState(0),[receiptPage,setReceiptPage]=useState(0);
 const previewSize=5;
 const lastIndex=(count:number)=>Math.max(0,Math.ceil(count/previewSize)-1);
 const clippedQueuePage=Math.min(queuePage,lastIndex(data?.queue.length??0));
 const clippedWalletPage=Math.min(walletPage,lastIndex(data?.requests.length??0));
 const clippedReceiptPage=Math.min(receiptPage,lastIndex(charges?.length??0));
 const reviewRef=useRef<HTMLHeadingElement>(null);
 useEffect(()=>{
  if(selected&&active==="agent-workspace")reviewRef.current?.focus();
 },[selected,active]);
 const agentWorkspace=data&&(
   <section className="desk-panel compact-pane" id="agent-workspace" tabIndex={-1} hidden={active!=="agent-workspace"}><h2>{directIssue?"Fund members":agentLanding?"Member top-ups":"Agent workspace"}</h2>
    {!data.application?<form onSubmit={event=>{event.preventDefault();void submit({action:"apply",name},"Application submitted.");}}>
     <label>Agent display name<input value={name} onChange={event=>setName(event.target.value)} minLength={2} maxLength={60} required/></label>
     <button className="desk-primary" disabled={locked}>Apply to become an agent</button>
    </form>:!data.currentAgent&&<p>{data.application.state==="pending"?"Your application is awaiting a decision.":data.application.state==="declined"?"Your application was declined.":"Your agent account is unavailable."}</p>}
    {data.currentAgent&&<>
     <p>{data.currentAgent.directIssue?<><strong>No stock top-up needed.</strong> Your personal balance doesn’t limit member funding.</>:<><strong>{credits(data.currentAgent.stock)}</strong> available in your stock</>}</p>
     <h3>Assigned top-ups{data.canFulfil?" ("+waitingCount+")":""}</h3>
     {!data.canFulfil&&<Notice kind="locked" title="Top-up fulfilment is unavailable."/>}
     {data.canFulfil&&!waitingCount&&<Notice kind="empty" title="No top-ups waiting." detail="Share your onboarding link. When an assigned member requests credits, you can fund them here."/>}
     {data.queue.slice(clippedQueuePage*previewSize,(clippedQueuePage+1)*previewSize).map(item=><article className="desk-entry" key={item.id}><TopUpSummary item={item}/>
      {item.state==="requested"&&data.canFulfil&&<button type="button" disabled={locked} aria-pressed={selected?.id===item.id} onClick={()=>{setSelected(item);setReference("");setReviewed(false);}}>Review top-up</button>}
     </article>)}
     <Pager index={clippedQueuePage} last={lastIndex(data.queue.length)} update={setQueuePage} name="Assigned top-up pages"/>
     {selected&&data.canFulfil&&<form aria-label="Confirm top-up" onSubmit={event=>void fulfil(event)}>
      <h3 ref={reviewRef} tabIndex={-1}>Fulfil {credits(selected.units)}</h3>
      <label>Verified reference<input value={reference} onChange={event=>setReference(event.target.value)} required pattern="[A-Za-z0-9_\-]+" minLength={3} maxLength={65} autoComplete="off"/></label>
      <label><span><input type="checkbox" checked={reviewed} onChange={event=>setReviewed(event.target.checked)} style={{width:"auto"}}/> I checked the request and its reference.</span></label>
      <div className="desk-actions"><button disabled={locked||!reviewed}>Confirm fulfilment</button><button type="button" disabled={locked} onClick={()=>setSelected(null)}>Cancel review</button></div>
     </form>}
    </>}
   </section>
 );
 const sharePanel=data?.currentAgent&&<section id="agent-sharing" className="desk-panel compact-pane" tabIndex={-1} hidden={active!=="agent-sharing"}>
     <h2>Share your onboarding link</h2>
     {active==="agent-sharing"&&<ReferralLink token={data.currentAgent.referralCode}/>}
     <form aria-label="Agent contact details" onSubmit={event=>{event.preventDefault();void submit({action:"set_agent_contacts",...contacts},"Contact details saved.");}}>
      <h3>How members reach you</h3>
      <p>Only members assigned to you can see these links when requesting credits. Leave a field blank to remove it.</p>
      <AgentContactFields value={contacts} onChange={setContacts} disabled={locked}/>
      <button className="desk-primary" disabled={locked}>Save contact details</button>
     </form>
   </section>;
 return <main className="connection-desk credits-workspace flagship-workspace compact-workspace">
  <NetworkNotice/>
  <header className="credits-masthead"><a href="/" aria-label="Emorva home"><img alt="" src="/assets/emorva-mark.png" width="32" height="32"/>Emorva</a><a href={checkout?checkoutConnectionReturn(checkout.connectionId):"/app"}>{checkout?"Back to connection":"Member space"}</a></header>
  <div className="desk-hero credits-intro"><p>{agentLanding?"EMORVA AGENTS":"EMORVA WALLET"}</p><h1>{agentLanding?"Agent workspace":"Website credits"}</h1><p>{agentLanding?"Review assigned top-ups, check your credit stock, or share your member onboarding link.":"Check your balance, manage top-ups and find your receipts."}</p></div>
  {data&&<CompactDock name="Wallet sections" items={showAgentFirst?pages:[pages[1],pages[2],{...pages[0],label:data.currentAgent?pages[0].label:"Agent"},...pages.slice(3)]} active={active} navigate={navigate}/>}
  {notice&&<Notice kind="success" title={notice}/>}
  {error&&<Notice kind="error" title={error.message} retryLabel="Refresh workspace" onRetry={()=>void refresh()} disabled={locked}/>}
  {!data&&error instanceof ExperienceError&&error.status===401&&<a className="desk-primary credits-signin" href={onboarding?referralSignin(onboarding):"/app"}>{onboarding?"Continue to Emorva":"Sign in to member space"}</a>}
  {loading&&<Notice kind="loading" title="Loading website credits…"/>}
  {data&&<>
   {showAgentFirst&&agentWorkspace}
   <section className="desk-panel compact-pane" id="your-wallet" tabIndex={-1} hidden={active!=="your-wallet"}><h2>{data.currentAgent?"Personal spending balance":"Your wallet"}</h2><p className="credits-balance"><strong>{data.balance.toLocaleString()}</strong><span>credits available</span></p>
    {data.selected?<p>{data.selected.active?"Your agent is "+data.selected.name+".":"Your assigned agent is unavailable."}</p>:<>
     {data.agents.length>0?<form onSubmit={event=>{event.preventDefault();void submit({action:"select",agentId:agent},"Agent selected.");}}>
      <label>Verified agent<select value={agent} onChange={event=>setAgent(event.target.value)} required><option value="">Choose an agent</option>{data.agents.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <button className="desk-primary" disabled={locked}>Select agent</button>
     </form>:<Notice kind="empty" title="No agents are available."/>}

    </>}
    <h3>Top-ups</h3>
    {checkout&&<p>After your top-up arrives, <a href={checkoutConnectionReturn(checkout.connectionId)}>return to this connection</a> to review the latest fee and balance.</p>}
    {data.canTopUp&&data.selected?.active&&!open?<form onSubmit={event=>void topUp(event)}>
      <label>Credit units<input type="number" min={1} max={1000000} step={1} required value={units} onChange={event=>setUnits(event.target.value)}/></label>
      <button className="desk-primary" disabled={locked}>Request top-up</button>
     </form>:!data.canTopUp&&<Notice kind="locked" title="Top-up requests are unavailable."/>}
    {data.canTopUp&&data.selected?.active&&<div className="agent-contact-options">
     {data.selected.contacts?.whatsapp||data.selected.contacts?.telegram?<><p>Contact {data.selected.name} about credits.</p><div className="desk-actions">
      {data.selected.contacts?.whatsapp&&<a className="desk-primary" href={data.selected.contacts.whatsapp} target="_blank" rel="noopener noreferrer">Message on WhatsApp</a>}
      {data.selected.contacts?.telegram&&<a className="desk-primary" href={data.selected.contacts.telegram} target="_blank" rel="noopener noreferrer">Message on Telegram</a>}
     </div></>:<p>Your agent hasn’t added contact links yet. You can still send a top-up request here.</p>}
    </div>}
    {!data.requests.length&&<Notice kind="empty" title="No top-ups yet."/>}
    {data.requests.slice(clippedWalletPage*previewSize,(clippedWalletPage+1)*previewSize).map(item=><article className="desk-entry" key={item.id}><TopUpSummary item={item}/>
     {item.state==="requested"&&<button type="button" disabled={locked} onClick={()=>void submit({action:"cancel",requestId:item.id},"Top-up cancelled.")}>Cancel request</button>}
    </article>)}
    <Pager index={clippedWalletPage} last={lastIndex(data.requests.length)} update={setWalletPage} name="Your top-up pages"/>
   </section>
   <section className="desk-panel compact-pane" id="credit-receipts" tabIndex={-1} hidden={active!=="credit-receipts"}><h2>Connection receipts</h2>
    <div className="desk-actions"><button type="button" disabled={!online||chargeLoading} onClick={()=>void loadCharges()}>{charges?"Refresh receipts":"Load receipts"}</button></div>
    {chargeLoading&&<p role="status">Loading receipts…</p>}
    {chargeError&&<p role="alert">{chargeError}</p>}
    {charges?.length===0&&<p role="status">No connection charges yet.</p>}
    {charges?.slice(clippedReceiptPage*previewSize,(clippedReceiptPage+1)*previewSize).map(({state,receipt})=><article className="desk-entry" key={receipt.id}>
     <div><strong>{credits(receipt.units)}</strong><small>{state==="charged"?"Charged":state==="credits_restored"?"Credits restored":"Needs review"}</small>
      <small>Receipt <code style={{overflowWrap:"anywhere"}}>{receipt.id}</code></small></div>
    </article>)}
    <Pager index={clippedReceiptPage} last={lastIndex(charges?.length??0)} update={setReceiptPage} name="Receipt pages"/>
   </section>
   {!showAgentFirst&&agentWorkspace}
   {sharePanel}
  </>}
  <footer className="credits-footer"><span>Emorva · For adults 18+</span><nav aria-label="Wallet help and legal"><a href="/safety">Safety</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a></nav></footer>
 </main>;
}
