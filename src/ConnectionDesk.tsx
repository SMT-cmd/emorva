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
 const [wallets,setWallets]=useState<Wallet[]>([]),[tab,setTab]=useState<"availability"|"requests"|"wallet"|"details"|"register">("availability");
 const headers={"authorization":"tma "+init,"content-type":"application/json"};
 async function api<T>(url:string,method="GET",body?:unknown):Promise<T>{
  const r=await fetch(url,{method,headers,body:body?JSON.stringify(body):undefined});
  const data=await r.json() as T&{error?:string};if(!r.ok)throw Error(data.error||"Request failed");return data;
 }
 async function load(){
  const [a,b,c]=await Promise.all([
   api<{sessions:Session[]}>("/api/availability"),
   api<{requests:Request[]}>("/api/introductions"),
   api<{wallets:Wallet[]}>("/api/wallet")
  ]);
  setSessions(a.sessions);setRequests(b.requests);setWallets(c.wallets);
 }
 useEffect(()=>{if(!init){setStatus("Open this screen through the official Emorva Telegram Mini App.");return}
  void load().catch(e=>setStatus(e instanceof Error?e.message:"Unable to load your dashboard"));
 },[init]);
 async function perform(action:()=>Promise<unknown>,success:string){
  if(busy)return;setBusy(true);setStatus("");
  try{await action();await load();setStatus(success)}catch(e){setStatus(e instanceof Error?e.message:"Unable to complete request")}finally{setBusy(false)}
 }
 async function saveDetails(e:FormEvent){e.preventDefault();await perform(()=>api("/api/private-profile","POST",profile),"Private details saved. They are not public.");}
 async function getDetails(){setTab("details");try{const result=await api<{email:string;phone:string}>("/api/private-profile");setProfile(result)}catch(e){setStatus(e instanceof Error?e.message:"Unable to load details")}}
 const active=sessions.filter(s=>s.state==="reserved"&&Date.parse(s.expires_at)>Date.now());
 return <main className="connection-desk">
  <header className="desk-top"><a href="/app">← Member space</a><a href="/">emorva.</a></header>
  <section className="desk-hero"><p className="desk-eyebrow">YOUR CONNECTION CENTRE</p><h1>Available to connect.<br/><em>On your terms.</em></h1><p>Manage availability, invitations, wallet and personal contact permissions in one private place.</p></section>
  {!init?<p className="desk-alert">{status}</p>:<>
   <div className="desk-tabs" role="navigation" aria-label="Connection tools">
    <button onClick={()=>setTab("register")} aria-current={tab==="register"?"page":undefined}>Registration</button>
    <button onClick={()=>setTab("availability")} aria-current={tab==="availability"?"page":undefined}>Availability</button>
    <button onClick={()=>setTab("requests")} aria-current={tab==="requests"?"page":undefined}>Requests</button>
    <button onClick={()=>setTab("wallet")} aria-current={tab==="wallet"?"page":undefined}>Wallet</button>
    <button onClick={()=>void getDetails()} aria-current={tab==="details"?"page":undefined}>Private details</button>
   </div>
   <p className="desk-feedback" role="status">{status}</p>
   {tab==="register"&&<ProfileExtras init={init}/>}
   {tab==="availability"&&<section className="desk-panel">
    <h2>Put yourself out there</h2><p>Be available to receive eligible requests for 24 hours. Your profile must be published and the category enabled first. Availability pricing is not active yet.</p>
    <label>Connection type<select value={intent} onChange={e=>setIntent(e.target.value)}>{INTENTS.map(i=><option value={i.id} key={i.id}>{i.label}</option>)}</select></label>
    <button className="desk-primary" disabled={busy} onClick={()=>void perform(()=>api("/api/availability","POST",{intent}),"Availability updated.")}>I'm available</button>
    <h3>My availability</h3>
    {active.length===0?<p className="desk-muted">No active availability sessions.</p>:active.map(s=><article key={s.id} className="desk-entry"><div><strong>{title(s.intent_id)}</strong><small>Until {new Date(s.expires_at).toLocaleString()}</small></div><button disabled={busy} onClick={()=>void perform(()=>api("/api/availability","DELETE",{id:s.id}),"Availability stopped.")}>Stop</button></article>)}
   </section>}
   {tab==="requests"&&<section className="desk-panel"><h2>Connection requests</h2><p>Both people must agree. No credit payment or phone sharing happens automatically until the financial settlement feature is safely enabled.</p>
    {requests.length===0?<p className="desk-muted">No invitations yet.</p>:requests.map(r=><article className="desk-entry" key={r.id}><div><strong>{title(r.intent_id)}</strong><small>{r.direction==="received"?"Received":"Sent"} · {r.state.replaceAll("_"," ")}</small></div><div className="desk-actions">
    {r.direction==="received"&&r.state==="requested"&&<><button disabled={busy} onClick={()=>void perform(()=>api("/api/intro-decision","POST",{id:r.id,action:"accept"}),"Request accepted. Settlement remains pending.")}>Accept</button><button disabled={busy} onClick={()=>void perform(()=>api("/api/intro-decision","POST",{id:r.id,action:"decline"}),"Request declined.")}>Decline</button></>}
    {r.direction==="sent"&&r.state==="requested"&&<button disabled={busy} onClick={()=>void perform(()=>api("/api/intro-decision","POST",{id:r.id,action:"cancel"}),"Request cancelled.")}>Cancel</button>}
    {r.state==="pending_payment"&&<><button disabled={busy} onClick={()=>void perform(()=>api("/api/contact-consent","POST",{introductionId:r.id,approve:true}),"Your phone-sharing consent is recorded; the number remains private.")}>Approve phone sharing</button><button disabled={busy} onClick={()=>void perform(()=>api("/api/contact-consent","POST",{introductionId:r.id,approve:false}),"Phone-sharing consent withdrawn.")}>Withdraw</button></>}
    </div></article>)}
   </section>}
   {tab==="wallet"&&<section className="desk-panel"><h2>Your wallet</h2><p>See recorded balances. Paid funding, deductions and contact release are not yet enabled.</p>
    {wallets.length===0?<p>No wallets set up yet.</p>:wallets.map(w=><article key={w.kind} className="desk-entry"><div><strong>{w.kind.replaceAll("_"," ")} · {w.currency}</strong><small>Reserved: {w.reserved}</small></div><strong>{w.balance}</strong></article>)}
    <p className="desk-muted">Telegram Stars and web payment integration will appear here after payment verification and refund handling are implemented.</p>
   </section>}
   {tab==="details"&&<section className="desk-panel"><h2>Private contact details</h2><p>Saved with server-side encryption. Neither your email nor phone number appears in discovery. A phone number is shared only after your explicit consent and completed payment settlement.</p>
    <form onSubmit={saveDetails} className="desk-form"><label>Email address<input type="email" required maxLength={254} value={profile.email} onChange={e=>setProfile({...profile,email:e.target.value})}/></label>
    <label>Phone number (optional)<input type="tel" placeholder="+2348012345678" value={profile.phone} onChange={e=>setProfile({...profile,phone:e.target.value})}/></label>
    <button type="submit" disabled={busy} className="desk-primary">Save private details</button></form>
   </section>}
  </>}
  <footer>Emorva · Adult members only · No contact exchange without consent</footer>
 </main>
}
