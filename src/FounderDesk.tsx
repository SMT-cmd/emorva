import {ReferralLink,ShareLink,agentApplicationLink} from "./ReferralLink";
import "./agent-application.css";
import StaffAccessPanel from "./StaffAccessPanel";
import {FounderProfileReviews} from "./ProfileReview";
import {NetworkNotice,Notice,useOnline} from "./ExperienceState";
import {useEffect,useRef,useState,type FormEvent} from "react";
import "./connection-desk.css";
import "./founder-desk.css";
type GoogleApi={accounts:{id:{initialize(o:{client_id:string;nonce:string;callback:(reply:{credential?:string})=>void}):void;renderButton(el:HTMLElement,o:{theme:string;size:string;text:string}):void;disableAutoSelect():void}}};
type Agent={id:string;name:string;state:string;stock:number;referralCode:string|null;agentState:string|null};
type Issuance={id:string;agentId:string;agentName:string|null;reference:string;units:number;receivedKobo:number;issuedAt:string};
type Workspace={agents:Agent[];issuance?:Issuance[];founderId:string;agencyEnabled:boolean;canIssue:boolean};
const counts=new Intl.NumberFormat("en-NG");
const money=new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN"});
const issuanceDate=new Intl.DateTimeFormat("en-NG",{dateStyle:"medium",timeStyle:"short",timeZone:"UTC"});
const agentStatus:Record<string,string>={approved:"Approved",pending:"Awaiting review",declined:"Declined",active:"Active",suspended:"Suspended"};
const dateLabel=(value:string)=>{
 const date=new Date(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)?value.replace(" ","T")+"Z":value);
 return Number.isNaN(date.getTime())?value:issuanceDate.format(date)+" UTC";
};
function google():GoogleApi|undefined{return (window as Window&{google?:GoogleApi}).google;}
function loadGoogle(){
 if(google())return Promise.resolve();
 return new Promise<void>((resolve,reject)=>{
  const script=document.createElement("script");script.src="https://accounts.google.com/gsi/client";script.async=true;
  script.addEventListener("load",()=>resolve(),{once:true});script.addEventListener("error",()=>reject(new Error("Google sign-in could not load.")),{once:true});
  document.head.appendChild(script);
 });
}
async function api(path:string,body?:object){
 const r=await fetch(path,body?{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)}:{});
 const data=await r.json() as {error?:string}&Record<string,unknown>;
 if(!r.ok)throw new Error(data.error||"This action could not be completed.");
 return data;
}
export default function FounderDesk(){
 const [note,setNote]=useState("Checking founder sign-in…"),[data,setData]=useState<Workspace|null>(null);
 const [busy,setBusy]=useState(false),[name,setName]=useState(""),[agentId,setAgentId]=useState(""),[reference,setReference]=useState(""),[units,setUnits]=useState(""),[receivedKobo,setReceived]=useState("");
 const online=useOnline();
 const [probe,setProbe]=useState(0),[booting,setBooting]=useState(true),[loadFailed,setLoadFailed]=useState(false);
 const [provider,setProvider]=useState<"telegram"|"supabase"|null>(null);
 const mount=useRef<HTMLDivElement|null>(null);
 const workspace=async()=>{const result=await api("/api/founder-workspace");setData(result as unknown as Workspace);};
 useEffect(()=>{
  let stop=false;
  setBooting(true);setLoadFailed(false);setProvider(null);
  void (async()=>{
   try{
    const state=await api("/api/founder-signin");
    if(stop)return;
    if(state.signedIn===true){await workspace();if(!stop)setNote("");return;}
    if(state.provider==="telegram"){setProvider("telegram");setNote("Open the Emorva Mini App, sign in on the website, then return here using the same browser.");return;}
    if(state.provider==="supabase"){setProvider("supabase");setNote("Sign in with your approved founder account.");return;}
    if(typeof state.clientId!=="string")throw new Error("Founder sign-in is not active yet.");
    const proof=await api("/api/founder-signin",{action:"start"});
    if(typeof proof.nonce!=="string")throw new Error("Could not prepare sign-in.");
    await loadGoogle();
    if(stop||!mount.current)return;
    const gis=google()?.accounts.id;
    if(!gis)throw new Error("Google sign-in could not load.");
    gis.initialize({client_id:state.clientId,nonce:proof.nonce,callback:({credential})=>{
     void (async()=>{try{await api("/api/founder-signin",{action:"finish",credential});await workspace();setNote("");}catch(e){setNote(e instanceof Error?e.message:"Sign-in failed.");}})();
    }});
    gis.renderButton(mount.current,{theme:"outline",size:"large",text:"signin_with"});setNote("Sign in with an approved Google account.");
   }catch(e){if(!stop){setLoadFailed(true);setNote(e instanceof Error?e.message:"Founder workspace is unavailable.");}}
   finally{if(!stop)setBooting(false);}
  })();
  return ()=>{stop=true;};
 },[probe]);
 const act=async(body:object)=>{
  if(busy||!online)return;setBusy(true);try{await api("/api/founder-workspace",body);await workspace();setNote("Saved.");}catch(e){setNote(e instanceof Error?e.message:"Unable to save.");}finally{setBusy(false);}
 };
 const issue=(ev:FormEvent)=>{ev.preventDefault();if(!data?.canIssue)return;void act({action:"issue",agentId,reference,units:Number(units),receivedKobo:Number(receivedKobo)});};
 const activeAgents=data?.agents.filter(a=>a.agentState==="active")??[];
 const pendingCount=data?.agents.filter(a=>a.state==="pending").length??0;
 const hasFounderAgent=data?.agents.some(a=>a.id===data.founderId);
 const founderReferral=activeAgents.find(a=>a.id===data?.founderId)?.referralCode;
 return <main className="connection-desk founder-desk" id="founder-top" tabIndex={-1}>
  <header className="founder-top">
   <a className="founder-brand" href="/" aria-label="Emorva home"><img src="/assets/emorva-mark.png" alt="" width="32" height="32"/>Emorva<span aria-hidden="true">.</span></a>
   {data&&<div className="desk-actions"><button type="button" onClick={()=>{void api("/api/founder-signin",{action:"logout"}).then(()=>window.location.reload()).catch(e=>setNote(String(e.message)));}}>Sign out</button></div>}
  </header>
  <NetworkNotice/>
  <div className="desk-hero founder-heading">
   <p className="desk-eyebrow">{data?"Private workspace":"Private founder access"}</p>
   <h1>Founder workspace</h1>
   <p>{data?"Review agent applications, manage credit stock and assign staff roles.":"Sign in with an approved account to manage Emorva."}</p>
  </div>
  {!data?<section className="desk-panel founder-access" aria-label="Founder access">
   {booting?<Notice kind="loading" title="Checking founder access…"/>:loadFailed?<Notice kind="error" title="Couldn’t open the founder workspace." detail={note} onRetry={()=>setProbe(n=>n+1)} disabled={!online}/>:<p className="founder-access-note" role="status">{note}</p>}
   <div ref={mount} className="founder-google"/>
   {provider==="telegram"&&<a className="desk-primary founder-access-link" href="https://t.me/EmorvaBot">Open Emorva in Telegram</a>}
   {provider==="supabase"&&<a className="desk-primary founder-access-link" href="/sign-in/email?next=founder">Sign in with email</a>}
  </section>:<>
   <section className="founder-overview" aria-labelledby="founder-overview-title">
    <div className="founder-overview-heading"><h2 id="founder-overview-title">At a glance</h2><span>From the agents shown here</span></div>
    <dl className="founder-metrics">
     <div><dt>Awaiting review</dt><dd>{counts.format(pendingCount)}</dd></div>
     <div><dt>Active agents</dt><dd>{counts.format(activeAgents.length)}</dd></div>
     <div className="founder-metric-status"><dt>Live stock issuance</dt><dd>{data.canIssue?"Enabled":"Off"}</dd></div>
    </dl>
   </section>
   <nav className="founder-jump" aria-label="Founder sections">
    <a href="#founder-agents">Agents</a>
    <a href="#founder-links">Share links</a>
    <a href="#founder-stock">Allocate credits</a>
    <a href="#founder-issuance">Stock history</a>
    <a href="#founder-staff">Staff access</a>
   </nav>
   <div role="status">{note&&<p className="desk-feedback">{note}</p>}</div>
   <section id="founder-links" className="desk-panel" tabIndex={-1} aria-labelledby="founder-links-title">
    <h2 id="founder-links-title">Share links</h2>
    <div className="founder-links-grid">
     <article><h3>Invite members to my agent account</h3>{founderReferral?<ReferralLink token={founderReferral}/>:<p>Enable your agent profile below to get your personal link.</p>}</article>
     <article><h3>Recruit new agents</h3><ShareLink href={agentApplicationLink} label="Agent application link" description="Send this link to prospective agents. Their application will come to you for review. Approved agents get their own referral link."/></article>
    </div>
   </section>
   <section id="founder-agents" className="desk-panel" tabIndex={-1} aria-labelledby="founder-agents-title">
    <h2 id="founder-agents-title">Agents and applications</h2>
    {!data.agents.length&&<Notice kind="empty" title="No applications yet" detail="New applications will appear here."/>}
    <div className="founder-records">
     {data.agents.map(a=><article className="desk-entry founder-record" key={a.id}>
      <div><strong>{a.name}</strong><small>{counts.format(a.stock)} credit units</small></div>
      <span className="founder-tag" data-state={a.state}>{agentStatus[a.state]??a.state}</span>
      {a.state==="pending"&&<div className="desk-actions"><button disabled={busy||!online} onClick={()=>void act({action:"approve",memberId:a.id})}>Approve</button> <button disabled={busy||!online} onClick={()=>void act({action:"decline",memberId:a.id})}>Decline</button></div>}
    {a.id!==data.founderId&&a.referralCode&&a.agentState==="active"&&<ReferralLink token={a.referralCode}/>}
     </article>)}
    </div>
   </section>
   <section id="founder-stock" className="desk-panel" tabIndex={-1} aria-labelledby="founder-stock-title">
    <h2 id="founder-stock-title">Allocate credits</h2>
    <p>Choose an approved agent, enter the credit units and record the verified receipt. The allocation goes into that agent’s stock.</p>
    {!data.canIssue&&<Notice kind="locked" title="Live credit issuance is off." detail="Allocation will unlock after the funding and reconciliation checks are complete."/>}
    <form className="founder-stock-form" onSubmit={issue} aria-busy={busy}><fieldset disabled={!data.canIssue||busy||!online}>
     <label>Agent <select required value={agentId} onChange={e=>setAgentId(e.target.value)}><option value="">Choose an agent</option>{activeAgents.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
     <label>Verified receipt reference <input required value={reference} onChange={e=>setReference(e.target.value)}/></label>
     <label>Credit units <input required type="number" min="1" max="1000000" step="1" value={units} onChange={e=>setUnits(e.target.value)}/></label>
     <label>Amount received in kobo (0 for founder stock) <input required type="number" min="0" value={receivedKobo} onChange={e=>setReceived(e.target.value)}/></label>
     <button className="desk-primary">{busy?"Saving…":"Allocate credits"}</button>
    </fieldset></form>
   </section>
   <section id="founder-issuance" className="desk-panel" tabIndex={-1} aria-labelledby="founder-issuance-title">
    <h2 id="founder-issuance-title">Recent stock issuance</h2>
    {!data.issuance?.length?<Notice kind="empty" title="No issuance recorded."/>:<div className="founder-records">{data.issuance.map(item=><article className="desk-entry founder-record founder-receipt" key={item.id}>
     <div><strong>{item.agentName||item.agentId}</strong><small>Receipt <code>{item.reference}</code></small><small>{dateLabel(item.issuedAt)}</small></div>
     <div><strong>{counts.format(item.units)} units</strong><small>{money.format(item.receivedKobo/100)} recorded</small></div>
    </article>)}</div>}
   </section>
   <FounderProfileReviews/>
   <div id="founder-staff" tabIndex={-1}><StaffAccessPanel/><section className="desk-panel founder-staff-placeholder"><h2>Staff access</h2><p>Staff controls appear here when available.</p></section></div>
   {(!hasFounderAgent||data.agencyEnabled)&&<section className="desk-panel founder-own-agent" aria-labelledby="founder-own-agent-title">
    <h2 id="founder-own-agent-title">My agent workspace</h2>
    {!hasFounderAgent&&<form onSubmit={ev=>{ev.preventDefault();void act({action:"enableFounderAgent",name});}}>
     <label>My agent name <input value={name} onChange={ev=>setName(ev.target.value)} required maxLength={60}/></label>
     <button className="desk-primary" disabled={busy||!online}>Enable my agent profile</button>
    </form>}
    {data.agencyEnabled&&<a className="founder-action" href="/app/credits">Open website credits</a>}
   </section>}
  </>}
  <footer className="founder-footer"><nav aria-label="Founder help and legal"><a href="/safety">Help &amp; safety</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="#founder-top">Back to top</a></nav><p>Emorva · Founder workspace</p></footer>
 </main>;
}
