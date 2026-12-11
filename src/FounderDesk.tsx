import StaffAccessPanel from "./StaffAccessPanel";
import {NetworkNotice,Notice,useOnline} from "./ExperienceState";
import {useEffect,useRef,useState,type FormEvent} from "react";
import "./connection-desk.css";
import "./founder-desk.css";
type GoogleApi={accounts:{id:{initialize(o:{client_id:string;nonce:string;callback:(reply:{credential?:string})=>void}):void;renderButton(el:HTMLElement,o:{theme:string;size:string;text:string}):void;disableAutoSelect():void}}};
type Agent={id:string;name:string;state:string;stock:number;referralCode:string|null;agentState:string|null};
type Issuance={id:string;agentId:string;agentName:string|null;reference:string;units:number;receivedKobo:number;issuedAt:string};
type Workspace={agents:Agent[];issuance?:Issuance[];founderId:string;agencyEnabled:boolean;canIssue:boolean};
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
 const issue=(ev:FormEvent)=>{ev.preventDefault();void act({action:"issue",agentId,reference,units:Number(units),receivedKobo:Number(receivedKobo)});};
 return <main className="connection-desk founder-desk"><NetworkNotice/>
  <header className="founder-top">
   <a className="founder-brand" href="/" aria-label="Emorva home"><img src="/assets/emorva-mark.png" alt="" width="32" height="32"/>Emorva<span aria-hidden="true">.</span></a>
   {data&&<div className="desk-actions"><button type="button" onClick={()=>{void api("/api/founder-signin",{action:"logout"}).then(()=>window.location.reload()).catch(e=>setNote(String(e.message)));}}>Sign out</button></div>}
  </header>
  <div className="desk-hero founder-heading"><h1>Founder workspace</h1><p>{data?"Manage agents, stock and staff access.":"Sign in to manage your Emorva workspace."}</p></div>
  {!data?<section className="desk-panel founder-access" aria-label="Founder access">
   {booting?<Notice kind="loading" title="Checking founder access…"/>:loadFailed?<Notice kind="error" title="Couldn’t open the founder workspace." detail={note} onRetry={()=>setProbe(n=>n+1)} disabled={!online}/>:<p className="founder-access-note" role="status">{note}</p>}
   <div ref={mount} className="founder-google"/>
   {provider==="telegram"&&<a className="desk-primary founder-access-link" href="https://t.me/EmorvaBot">Open Emorva in Telegram</a>}
   {provider==="supabase"&&<a className="desk-primary founder-access-link" href="/sign-in/email?next=founder">Sign in with email</a>}
  </section>:<>
   <nav className="founder-jump" aria-label="Founder sections">
    <a href="#founder-agents">Agents</a>
    <a href="#founder-stock">Issue stock</a>
    <a href="#founder-issuance">Stock history</a>
    <a href="#founder-staff">Staff access</a>
   </nav>
   <div role="status">{note&&<p className="desk-feedback">{note}</p>}</div>
   {!data.agents.some(a=>a.id===data.founderId)&&<section className="desk-panel"><h2>My agent profile</h2><form onSubmit={ev=>{ev.preventDefault();void act({action:"enableFounderAgent",name});}}><label>My agent name <input value={name} onChange={ev=>setName(ev.target.value)} required maxLength={60}/></label><button className="desk-primary" disabled={busy||!online}>Enable my agent profile</button></form></section>}
   <section id="founder-agents" className="desk-panel" tabIndex={-1}><h2>Agents and applications</h2>{!data.agents.length&&<Notice kind="empty" title="No applications yet" detail="New applications will appear here."/>}{data.agents.map(a=><article className="desk-entry" key={a.id}><div><strong>{a.name}</strong><small>{a.state} · {a.stock.toLocaleString()} units</small></div>
    {a.state==="pending"&&<div className="desk-actions"><button disabled={busy||!online} onClick={()=>void act({action:"approve",memberId:a.id})}>Approve</button> <button disabled={busy||!online} onClick={()=>void act({action:"decline",memberId:a.id})}>Decline</button></div>}
    {a.referralCode&&a.agentState==="active"&&<p>Referral code: <code>{a.referralCode}</code> · Website signup is required before a referral can be redeemed.</p>}
   </article>)}</section>
   <section id="founder-stock" className="desk-panel" tabIndex={-1}><h2>Issue stock</h2>{!data.canIssue?<p>Live credit issuance is off.</p>:<form onSubmit={issue}>
    <label>Agent <select required value={agentId} onChange={e=>setAgentId(e.target.value)}><option value="">Choose an agent</option>{data.agents.filter(a=>a.agentState==="active").map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
    <label>Verified receipt reference <input required value={reference} onChange={e=>setReference(e.target.value)}/></label>
    <label>Credit units <input required type="number" min="1" value={units} onChange={e=>setUnits(e.target.value)}/></label>
    <label>Amount received in kobo (0 for founder stock) <input required type="number" min="0" value={receivedKobo} onChange={e=>setReceived(e.target.value)}/></label>
    <button className="desk-primary" disabled={busy||!online}>Record issuance</button>
   </form>}</section>
   {data.agencyEnabled&&<section className="desk-panel"><h2>My agent workspace</h2><a href="/app/credits">Open website credits</a></section>}
   <section id="founder-issuance" className="desk-panel" tabIndex={-1}><h2>Recent stock issuance</h2>
    {!data.issuance?.length?<Notice kind="empty" title="No issuance recorded."/>:data.issuance.map(item=><article className="desk-entry" key={item.id}>
     <div><strong>{item.agentName||item.agentId}</strong><small>Receipt <code style={{overflowWrap:"anywhere"}}>{item.reference}</code></small><small>{item.issuedAt} UTC</small></div>
     <div><strong>{item.units.toLocaleString()} units</strong><small>{item.receivedKobo.toLocaleString()} kobo recorded</small></div>
    </article>)}
   </section>
   <div id="founder-staff" tabIndex={-1}><StaffAccessPanel/></div>
  </>}
  <footer className="founder-footer"><nav aria-label="Founder help and legal"><a href="/safety">Help &amp; safety</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a></nav></footer>
 </main>;
}
