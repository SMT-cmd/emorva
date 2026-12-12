import {CompletionDialog} from "./CompletionDialog";
import AccessDock from "./AccessDock";
import {CompactDock,useWorkspacePage,type WorkspaceLink} from "./CompactWorkspace";
import "./compact-workspace.css";
import {BootState,Ambient,AppHelp,ReconnectNotice} from "./AppChrome";
import {FailureNotice,NetworkNotice,Notice,readAccountJson,useOnline} from "./ExperienceState";
import {useEffect,useState,type FormEvent} from "react";
import {INTENTS} from "../shared/catalog";
import "./connection-desk.css";
import ProfileExtras from "./ProfileExtras";
type Session={id:string;intent_id:string;state:string;expires_at:string};
type Request={id:string;intent_id:string;state:string;direction:string;created_at:string};
type Wallet={kind:string;currency:string;balance:number;reserved:number};
const title=(id:string)=>INTENTS.find(x=>x.id===id)?.label||id;
export default function ConnectionDesk(){
 const init=window.Telegram?.WebApp?.initData||"";
 const [status,setStatus]=useState(""),[busy,setBusy]=useState(false),[profile,setProfile]=useState({email:"",phone:""});
 const [intent,setIntent]=useState("friends"),[sessions,setSessions]=useState<Session[]>([]),[requests,setRequests]=useState<Request[]>([]);
 const [wallets,setWallets]=useState<Wallet[]>([]);
 const panes:WorkspaceLink[]=[{id:"availability",label:"Available",icon:"people"},{id:"requests",label:"Requests",icon:"help"},{id:"wallet",label:"Wallet",icon:"wallet"},{id:"details",label:"Private details",icon:"shield"},{id:"register",label:"Registration",icon:"people"}];
 const {active:tab,navigate}=useWorkspacePage(panes,"availability");
 const dock:WorkspaceLink[]=[{id:"member-home",label:"Home",icon:"home",href:"/app"},...panes.slice(0,3)];
 const online=useOnline();
 const [detailsLoading,setDetailsLoading]=useState(false),[detailsReady,setDetailsReady]=useState(false);
 const [loading,setLoading]=useState(true),[failure,setFailure]=useState<unknown>(null),[confirmed,setConfirmed]=useState(false);
 const [confirmationTab,setConfirmationTab]=useState("");
 useEffect(()=>{setConfirmed(false);setStatus("");},[tab]);
 const headers={"authorization":"tma "+init,"content-type":"application/json"};
 async function api<T>(url:string,method="GET",body?:unknown):Promise<T>{
  return readAccountJson<T>(url,{method,headers,body:body?JSON.stringify(body):undefined});
 }
 async function load(){
  const [a,b,c]=await Promise.all([
   api<{sessions:Session[]}>("/api/availability"),
   api<{requests:Request[]}>("/api/introductions"),
   api<{wallets:Wallet[]}>("/api/wallet")
  ]);
  if(!Array.isArray(a.sessions)||!Array.isArray(b.requests)||!Array.isArray(c.wallets))throw new Error("Emorva could not confirm the connection centre.");
  setSessions(a.sessions);setRequests(b.requests);setWallets(c.wallets);
 }
 async function refresh(){setLoading(true);setFailure(null);setConfirmed(false);setStatus("");try{await load();if(tab==="details")await readDetails();}catch(e){setFailure(e);}finally{setLoading(false);}}
 useEffect(()=>{if(!init){setLoading(false);return;}void refresh();},[init]);
 async function perform(action:()=>Promise<unknown>,success:string){
  if(busy||!online||loading||failure!=null)return;setBusy(true);setStatus("");setConfirmed(false);setFailure(null);
  try{const result=await action() as {ok?:boolean};if(result?.ok!==true)throw new Error("Emorva could not confirm the action. Refresh before repeating it.");setConfirmationTab(tab);setConfirmed(true);setStatus(success);try{await load();}catch(error){setFailure(error);}}
  catch(e){setFailure(e);}finally{setBusy(false)}
 }
 async function saveDetails(e:FormEvent){e.preventDefault();await perform(()=>api("/api/private-profile","POST",profile),"Private details saved. They are not public.");}
 async function readDetails(){setDetailsLoading(true);setDetailsReady(false);try{const result=await api<{email:string;phone:string}>("/api/private-profile");if(typeof result.email!=="string"||typeof result.phone!=="string")throw new Error("Emorva could not confirm your private contact details.");setProfile(result);setDetailsReady(true);}finally{setDetailsLoading(false);}}
 async function getDetails(){if(!online||busy||loading||detailsLoading)return;setFailure(null);try{await readDetails();}catch(e){setFailure(e);}}
 useEffect(()=>{if(init&&tab==="details"&&!loading&&!detailsReady&&!detailsLoading)void getDetails();},[tab,loading,init]);
 const active=sessions.filter(s=>s.state==="reserved"&&Date.parse(s.expires_at)>Date.now());
 return <main className="connection-desk flagship-workspace compact-workspace"><Ambient/><NetworkNotice/><ReconnectNotice/>
  <header className="desk-top"><a href="/app">← Member space</a><a href="/app"><img src="/assets/emorva-mark.png" width="32" height="32" alt=""/> Emorva</a><AppHelp/></header>
  <section className="desk-hero"><p className="desk-eyebrow">YOUR CONNECTION CENTRE</p><h1>Available to connect.<br/><em>On your terms.</em></h1><p>Manage availability, invitations, wallet and personal contact permissions in one private place.</p></section>
  {!init?<><Notice kind="locked" title="Open this screen through the official Emorva Telegram Mini App."/><a className="member-secondary" href="/app">Back to member space</a></>:<>
   <CompactDock name="Connection tools" items={dock} active={tab} navigate={navigate}/>
   <nav className="agent-quick-links" aria-label="Account tools"><a className="founder-light-action" href="#register" onClick={e=>navigate(e,"register")}>Registration</a><a className="founder-light-action" href="#details" onClick={e=>navigate(e,"details")}>Private details</a></nav>
   {loading&&<BootState title="Loading connection centre…"/>}
   {busy&&<Notice kind="saving" title="Submitting…"/>}
   {!busy&&confirmed&&confirmationTab===tab&&status&&<CompletionDialog title={status} onDismiss={()=>{setConfirmed(false);setStatus("");}}/>}
   {failure!=null&&<FailureNotice error={failure} onRetry={()=>void refresh()} disabled={busy||loading||!online}/>}
   {!loading&&failure==null&&<>
   {tab==="register"&&<ProfileExtras init={init}/>}
   {tab==="availability"&&<section className="desk-panel">
    <h2>Put yourself out there</h2><p>Be available to receive eligible requests for 24 hours. Your profile must be published and the category enabled first. Availability pricing is not active yet.</p>
    <label>Connection type<select value={intent} onChange={e=>setIntent(e.target.value)}>{INTENTS.map(i=><option value={i.id} key={i.id}>{i.label}</option>)}</select></label>
    <button className="desk-primary" disabled={busy||!online||loading} onClick={()=>void perform(()=>api("/api/availability","POST",{intent}),"Availability updated.")}>I'm available</button>
    <h3>My availability</h3>
    {active.length===0?<Notice kind="empty" title="No active availability sessions."/>:active.map(s=><article key={s.id} className="desk-entry"><div><strong>{title(s.intent_id)}</strong><small>Until {new Date(s.expires_at).toLocaleString()}</small></div><button disabled={busy||!online||loading} onClick={()=>void perform(()=>api("/api/availability","DELETE",{id:s.id}),"Availability stopped.")}>Stop</button></article>)}
   </section>}
   {tab==="requests"&&<section className="desk-panel"><h2>Connection requests</h2><p>Both people must agree. No credit payment or phone sharing happens automatically until the financial settlement feature is safely enabled.</p>
    {requests.length===0?<Notice kind="empty" title="No invitations yet."/>:requests.map(r=><article className="desk-entry" key={r.id}><div><strong>{title(r.intent_id)}</strong><small>{r.direction==="received"?"Received":"Sent"} · {r.state.replaceAll("_"," ")}</small></div><div className="desk-actions">
    {r.direction==="received"&&r.state==="requested"&&<><button disabled={busy||!online||loading} onClick={()=>void perform(()=>api("/api/intro-decision","POST",{id:r.id,action:"accept"}),"Request accepted. Settlement remains pending.")}>Accept</button><button disabled={busy||!online||loading} onClick={()=>void perform(()=>api("/api/intro-decision","POST",{id:r.id,action:"decline"}),"Request declined.")}>Decline</button></>}
    {r.direction==="sent"&&r.state==="requested"&&<button disabled={busy||!online||loading} onClick={()=>void perform(()=>api("/api/intro-decision","POST",{id:r.id,action:"cancel"}),"Request cancelled.")}>Cancel</button>}
    {r.state==="pending_payment"&&<><button disabled={busy||!online||loading} onClick={()=>void perform(()=>api("/api/contact-consent","POST",{introductionId:r.id,approve:true}),"Your phone-sharing consent is recorded; the number remains private.")}>Approve phone sharing</button><button disabled={busy||!online||loading} onClick={()=>void perform(()=>api("/api/contact-consent","POST",{introductionId:r.id,approve:false}),"Phone-sharing consent withdrawn.")}>Withdraw</button></>}
    </div></article>)}
   </section>}
   {tab==="wallet"&&<section className="desk-panel"><h2>Your wallet</h2><p>See recorded balances. Paid funding, deductions and contact release are not yet enabled.</p>
    {wallets.length===0?<Notice kind="empty" title="No wallets set up yet."/>:wallets.map(w=><article key={w.kind} className="desk-entry"><div><strong>{w.kind.replaceAll("_"," ")} · {w.currency}</strong><small>Reserved: {w.reserved}</small></div><strong>{w.balance}</strong></article>)}
    <p className="desk-muted">Telegram Stars and web payment integration will appear here after payment verification and refund handling are implemented.</p>
   </section>}
   {tab==="details"&&<section className="desk-panel"><h2>Private contact details</h2><p>Saved with server-side encryption. Neither your email nor phone number appears in discovery. A phone number is shared only after your explicit consent and completed payment settlement.</p>
    {detailsLoading?<Notice kind="loading" title="Loading private details…"/>:detailsReady?<form onSubmit={saveDetails} className="desk-form"><label>Email address<input type="email" required maxLength={254} value={profile.email} onChange={e=>setProfile({...profile,email:e.target.value})}/></label>
    <label>Phone number (optional)<input type="tel" placeholder="+2348012345678" value={profile.phone} onChange={e=>setProfile({...profile,phone:e.target.value})}/></label>
    <button type="submit" disabled={busy||!online||loading} className="desk-primary">Save private details</button></form>:<Notice kind="locked" title="Private details not loaded." onRetry={()=>void getDetails()} disabled={!online}/>}
   </section>}
  </>}
  </>}
  {!init&&<AccessDock/>}
 </main>
}
