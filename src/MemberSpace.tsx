import {BlockMember,BlockingSettings,type BlockEntry} from "./MemberBlocking";
import NotificationPreference from "./NotificationPreference";
import ReportProfile from "./ReportProfile";
import {ExperienceError,NetworkNotice,Notice,readAccountJson,useOnline} from "./ExperienceState";
import {useEffect,useMemo,useState,type FormEvent} from "react";
import {GROUPS,INTENTS,type GroupId} from "../shared/catalog";
import "./members.css";
import {emailAction} from "./EmailSignin";
import InstallEmorva from "./InstallEmorva";
import {OpenWebsite,telegramWeb} from "./TelegramWebSignin";
type Member={id:string;status:string;ageAssurance:string;identityVerification:string;profile:{public_name?:string;age_years?:number;city?:string;area?:string;bio?:string;visibility?:string}|null;intents:string[];wallets:{kind:string;balance:number;reserved:number}[]};
type Result={id:string;name:string;age:number;city:string;bio:string;identityStatus:string};
type Intro={id:string;intent_id:string;state:string;direction:string;created_at:string;expires_at:string};
declare global {interface Window {Telegram?:{WebApp?:{initData?:string;ready?:()=>void;expand?:()=>void;openLink?:(url:string)=>void}}}}
type Availability={available:boolean;endsAt:number|null};
type MemberTab="profile"|"discover"|"requests";
const memberTabs:ReadonlyArray<{id:MemberTab;label:string}>=[
 {id:"discover",label:"Discover"},{id:"requests",label:"Requests"},{id:"profile",label:"Profile"}
];
function currentTab():MemberTab{
 const query=new URLSearchParams(location.search),view=query.get("view");
 if(view==="profile"||view==="discover"||view==="requests")return view;
 return INTENTS.some(intent=>intent.id===query.get("intent"))?"discover":"profile";
}
const requestState:Record<string,string>={requested:"Waiting for a response",both_accepted:"Mutual interest",declined:"Declined",cancelled:"Withdrawn",withdrawn:"Withdrawn",expired:"Expired",paid:"Paid",completed:"Complete"};
function tabIcon(tab:MemberTab){
 const paths:Record<MemberTab,string>={discover:"M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm3.2 5.8-1.8 4.6-4.6 1.8 1.8-4.6 4.6-1.8Z",requests:"M4 5h16v11h-6l-3 3v-3H4V5Zm4 4h8m-8 3h5",profile:"M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8v-2a7 7 0 0 1 14 0v2"};
 return <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={paths[tab]}/></svg>;
}
function parseAvailability(value:unknown):Availability|null{
 if(!value||typeof value!=="object"||!("available" in value)||!("endsAt" in value)||typeof value.available!=="boolean")return null;
 const endsAt=value.endsAt;
 return endsAt===null||(typeof endsAt==="number"&&Number.isSafeInteger(endsAt))?{available:value.available,endsAt}:null;
}
function authHeaders(init:string){return {...(init?{"authorization":"tma "+init}:{}),"content-type":"application/json"}}
const fmt=(x:number)=>new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN",maximumFractionDigits:0}).format(x);
export default function MemberSpace(){
 const init=window.Telegram?.WebApp?.initData||"";
 const online=useOnline();
 const [probe,setProbe]=useState(0);
 const [web,setWeb]=useState({enabled:false,signedIn:false,checked:false,error:false});
 const [emailWeb,setEmailWeb]=useState({enabled:false,signedIn:false,checked:false,error:false});
 const signedIn=!!init||web.signedIn||emailWeb.signedIn;
 useEffect(()=>{
  let live=true;
  for(const [endpoint,update] of [["/api/email-signin",setEmailWeb],["/api/telegram-web-signin",setWeb]] as const){
   update(old=>({...old,checked:false,error:false}));
   void readAccountJson<{enabled?:boolean;signedIn?:boolean}>(endpoint)
    .then(state=>{if(live)update({enabled:state.enabled===true,signedIn:state.signedIn===true,checked:true,error:false});})
    .catch(error=>{if(live)update(old=>({...old,checked:true,error:!(error instanceof ExperienceError&&error.status===404)}));});
  }
  return ()=>{live=false;};
 },[probe]);
 const intentParam=new URLSearchParams(window.location.search).get("intent");
 const requestedIntent=INTENTS.find(item=>item.id===intentParam);
 const [member,setMember]=useState<Member|null>(null),[status,setStatus]=useState(""),[accountState,setAccountState]=useState<"loading"|"ready"|"error"|"expired"|"locked">("loading");
 const [name,setName]=useState(""),[age,setAge]=useState(""),[city,setCity]=useState(""),[area,setArea]=useState(""),[bio,setBio]=useState("");
 const [intentIds,setIntentIds]=useState<string[]>([]),[discoverable,setDiscoverable]=useState(false),[group,setGroup]=useState<GroupId>("dating");
 const [tab,setTab]=useState<MemberTab>(currentTab),[results,setResults]=useState<Result[]>([]),[requests,setRequests]=useState<Intro[]>([]),[requestStateStatus,setRequestStateStatus]=useState<"loading"|"ready"|"error">("loading");
 const [targetIntent,setTargetIntent]=useState<string>(requestedIntent?.id||"casual"),[searchCity,setSearchCity]=useState(""),[minAge,setMinAge]=useState(22),[maxAge,setMaxAge]=useState(40),[busy,setBusy]=useState(false);
 const [searchState,setSearchState]=useState<"idle"|"loading"|"ready"|"error">("idle");
 const [reportsEnabled,setReportsEnabled]=useState(false);
 useEffect(()=>{if(!signedIn)return;let live=true;void readAccountJson<{enabled?:boolean}>("/api/member-report").then(v=>{if(live)setReportsEnabled(v.enabled===true);}).catch(()=>{});return ()=>{live=false;};},[signedIn]);
 const [blocking,setBlocking]=useState<{enabled:boolean;managed:boolean;items:BlockEntry[]}>({enabled:false,managed:false,items:[]});
 const refreshBlocks=async()=>{try{const x=await readAccountJson<{enabled:boolean;managed?:boolean;items?:BlockEntry[]}>("/api/member-blocking",{headers:authHeaders(init)});setBlocking({enabled:x.enabled===true,managed:x.managed===true,items:x.items??[]});}catch{/* Keep existing setting state until refresh succeeds. */}};
 useEffect(()=>{if(signedIn)void refreshBlocks();},[signedIn,init]);
 const onBlocked=(profileId?:string,connectionId?:string)=>{
  if(profileId)setResults(existing=>existing.filter(r=>r.id!==profileId));
  if(connectionId)setRequests(existing=>existing.filter(r=>r.id!==connectionId));
  setStatus("Account blocked. No notice was sent.");void refreshBlocks();
 };
 const canMatch=member?.status==="active"&&member?.ageAssurance==="passed";
 const [availability,setAvailability]=useState<Availability|null>(null);
 useEffect(()=>{const onBack=()=>{setTab(currentTab());setStatus("");};window.addEventListener("popstate",onBack);return ()=>window.removeEventListener("popstate",onBack);},[]);
 const navigate=(view:MemberTab)=>{
  if(view===tab)return;
  const destination=new URL(location.href);destination.searchParams.set("view",view);history.pushState(null,"",destination);
  setStatus("");setTab(view);
  requestAnimationFrame(()=>document.getElementById("member-content")?.focus());
 };
 const credit=member?.wallets.find(x=>x.kind==="search")?.balance??0;
 const selectedIntent=useMemo(()=>INTENTS.find(x=>x.id===targetIntent),[targetIntent]);
 const load=async(refreshProfile=true)=>{
  const body=await readAccountJson<Member>("/api/me",{headers:authHeaders(init)});
  setMember(body);
  if(refreshProfile){setName(body.profile?.public_name||"");setAge(String(body.profile?.age_years||""));setCity(body.profile?.city||"");setArea(body.profile?.area||"");setBio(body.profile?.bio||"");
  setSearchCity(body.profile?.city||"");setIntentIds(body.intents||[]);setDiscoverable(body.profile?.visibility==="discovery");}
  setAccountState("ready");
 };
 const startAccount=async()=>{setAccountState("loading");setStatus("");try{await load();}catch(e){setAccountState(e instanceof ExperienceError&&e.status===401?"expired":e instanceof ExperienceError&&e.status===403?"locked":"error");setStatus(e instanceof Error?e.message:"Unable to load your account.");}};
 useEffect(()=>{if(!signedIn)return;window.Telegram?.WebApp?.ready?.();window.Telegram?.WebApp?.expand?.();void startAccount();},[init,signedIn]);
 const submit=async(e:FormEvent)=>{e.preventDefault();if(!signedIn||busy||!online)return;setBusy(true);setStatus("Saving your profile…");
  try{const r=await fetch("/api/me",{method:"POST",headers:authHeaders(init),body:JSON.stringify({name,age:Number(age),city,area,bio,intents:intentIds,discoverable})});
    const body=await r.json() as {error?:string};if(!r.ok)throw new Error(body.error||"Unable to save");
    await load();setStatus("Profile saved securely.");}
  catch(e){setStatus(e instanceof Error?e.message:"Unable to save")}finally{setBusy(false)}
 };
 const search=async(e:FormEvent)=>{e.preventDefault();if(!canMatch||busy||!online)return;setBusy(true);setStatus("");setSearchState("loading");setResults([]);
  try{const r=await fetch("/api/search",{method:"POST",headers:{...authHeaders(init),"Idempotency-Key":crypto.randomUUID()},body:JSON.stringify({intent:targetIntent,city:searchCity,minAge,maxAge})});
   const data=await r.json() as {matches?:Result[];error?:string;creditsUsed?:number;message?:string};
   if(!r.ok)throw new Error(data.error||"Search unavailable");setResults(data.matches||[]);
   setSearchState("ready");setStatus(data.message||"Search complete");void load(false).catch(()=>{});}
  catch(e){setSearchState("error");setStatus(e instanceof Error?e.message:"Search unavailable")}finally{setBusy(false)}
 };
 const requestIntro=async(candidate:Result)=>{if(!canMatch||busy||!online)return;setBusy(true);
  try{const r=await fetch("/api/introductions",{method:"POST",headers:authHeaders(init),body:JSON.stringify({recipientId:candidate.id,intent:targetIntent})});
   const data=await r.json() as {error?:string};if(!r.ok)throw new Error(data.error||"Request failed");
   setStatus("Your interest request is saved. No payment or contact exchange has occurred.");}
  catch(e){setStatus(e instanceof Error?e.message:"Request failed")}finally{setBusy(false)}
 };
 const loadRequests=async()=>{if(!canMatch)return;setRequestStateStatus("loading");try{const r=await fetch("/api/introductions",{headers:authHeaders(init)});const d=await r.json() as {requests?:Intro[]};if(!r.ok)throw new Error("Request list unavailable.");setRequests(d.requests||[]);setRequestStateStatus("ready");}catch{setRequestStateStatus("error");}};
 useEffect(()=>{if(tab==="requests"&&canMatch)void loadRequests();},[tab,canMatch,init]);
 const decideIntro=async(id:string,decision:"accept"|"decline"|"cancel"|"withdraw")=>{
  if(!canMatch||busy||!online)return;
  setBusy(true);
  try{
   const r=await fetch("/api/introduction-decision",{method:"POST",headers:authHeaders(init),body:JSON.stringify({id,decision})});
   const d=await r.json() as {error?:string};
   if(!r.ok)throw new Error(d.error||"This request could not be updated.");
   await loadRequests();
   setStatus(decision==="accept"?"You both expressed interest. No contacts were shared and no one was charged.":"Introduction request closed.");
  }catch(e){setStatus(e instanceof Error?e.message:"This request could not be updated.");await loadRequests();}
  finally{setBusy(false);}
 };
 const reviewFee=async(id:string)=>{
  if(!canMatch||busy||!online)return;
  setBusy(true);
  try{
   const r=await fetch("/api/connection-quote?channel=telegram&id="+encodeURIComponent(id),{headers:authHeaders(init)});
   const q=await r.json() as {guidePriceNgn?:number;error?:string;paymentEnabled?:boolean};
   if(!r.ok||typeof q.guidePriceNgn!=="number")throw new Error(q.error||"Connection fee unavailable.");
   setStatus("Connection fee at launch: "+fmt(q.guidePriceNgn)+". You both agreed to the introduction. Telegram checkout is not enabled; no payment is due.");
  }catch(e){setStatus(e instanceof Error?e.message:"Connection fee unavailable.")}
  finally{setBusy(false);}
 };
 useEffect(()=>{
  if(!signedIn)return;
  let cancelled=false;
  void fetch("/api/free-availability",{headers:authHeaders(init)})
   .then(async r=>{if(r.ok&&!cancelled){const state=parseAvailability(await r.json());if(!cancelled&&state)setAvailability(state);}})
   .catch(()=>{});
  return ()=>{cancelled=true;};
 },[init,signedIn]);
 const updateAvailability=async(action:"start"|"pause")=>{
  if(!signedIn||busy||!online)return;
  setBusy(true);
  try{
   const r=await fetch("/api/free-availability",{method:"POST",headers:authHeaders(init),body:JSON.stringify({action})});
   const body=await r.json(); const data=parseAvailability(body);
   if(!r.ok||!data){
    const msg=body&&typeof body==="object"&&"error" in body&&typeof body.error==="string"?body.error:"Unable to change availability.";
    throw new Error(msg);
   }
   setAvailability(data);
   setStatus(data.available?"Available for 24 hours. No credits charged.":"Availability paused.");
  }catch(e){setStatus(e instanceof Error?e.message:"Unable to change availability.")}
  finally{setBusy(false);}
 };
 return <main className={"member-app"+(signedIn?" member-app-signed":"")}>
  <header className="member-header"><a className="member-brand" href="/" aria-label="Emorva home"><img src="/assets/emorva-mark.png" alt="" width="34" height="34"/>emorva<span aria-hidden="true">.</span></a>{init&&accountState==="ready"&&<a href="/app/desk" className="member-secondary">Connection centre</a>}</header>
  <NetworkNotice/>
  {!signedIn?(!web.checked||!emailWeb.checked?<section className="member-panel member-entry"><Notice kind="loading" title="Checking your sign-in…" /></section>:
  web.error||emailWeb.error?<section className="member-panel member-entry"><h1>Sign-in check incomplete</h1><Notice kind="error" title="We couldn’t check your sign-in." detail="Reconnect and try again. You can still open Emorva in Telegram." disabled={!online} onRetry={()=>setProbe(n=>n+1)}/><a className="member-secondary" href="https://t.me/EmorvaBot">Open Telegram</a></section>:
  <section className="member-panel member-entry"><p className="member-kicker">EMORVA • ADULTS 18+</p><h1>Your space to connect.</h1><p>Sign in to manage your profile and connection requests.</p><a className="member-primary" href="https://t.me/EmorvaBot">Continue with Telegram</a>{emailWeb.enabled&&<p><a className="member-secondary" href="/sign-in/email">Continue with email</a></p>}</section>):
  accountState!=="ready"?<section className="member-panel member-entry"><h1>Your Emorva account</h1>
  {accountState==="loading"?<Notice kind="loading" title="Loading your account…"/>:accountState==="expired"?<>
   <Notice kind="locked" title="Your session ended." detail="Sign in again to get back to your account."/>
   <a className="member-primary" href={init?"https://t.me/EmorvaBot":emailWeb.enabled?"/sign-in/email":"https://t.me/EmorvaBot"}>Sign in again</a>
  </>:accountState==="locked"?<Notice kind="locked" title="Account access unavailable" detail="This account can’t be opened right now."/>:
  <Notice kind="error" title="Couldn’t load your account." detail={status} onRetry={()=>void startAccount()} disabled={!online}/>}</section>:
  <>
  <nav aria-label="Member space" className="member-tabs">{memberTabs.map(item=><button type="button" key={item.id} aria-current={tab===item.id?"page":undefined} className={tab===item.id?"active":""} onClick={()=>navigate(item.id)}>{tabIcon(item.id)}<span>{item.label}</span></button>)}</nav>
  <div className="member-content" id="member-content" tabIndex={-1}>
  <p role="status" className="member-status">{status}</p>

  {tab==="profile"&&<section className="member-panel experience-enter"><div className="member-panel-head"><h2>Your profile</h2><span className="member-verification">{member?.ageAssurance==="passed"?"Age verified":"Age verification needed"}</span></div>
  <p className="member-note">Your profile stays private until you verify your age and choose to be discoverable.</p>
  <form onSubmit={submit} className="member-form"><label>Display name<input required minLength={2} maxLength={40} value={name} onChange={e=>setName(e.target.value)} placeholder="What should we call you?"/></label>
  <div className="member-two"><label>Age<input required type="number" min={18} max={99} value={age} onChange={e=>setAge(e.target.value)}/></label><label>City<input required value={city} maxLength={60} onChange={e=>setCity(e.target.value)} placeholder="Lagos"/></label></div>
  <details className="member-details"><summary>Optional profile details</summary><div className="member-details-body"><label>Area (optional)<input value={area} maxLength={60} onChange={e=>setArea(e.target.value)} placeholder="Ikeja"/></label>
  <label>About you<textarea value={bio} onChange={e=>setBio(e.target.value)} maxLength={400} placeholder="Your interests and what makes a great connection…"/></label></div></details>
  <details className="member-details"><summary>Connection preferences{intentIds.length>0&&<span>{intentIds.length} selected</span>}</summary><div className="member-details-body"><div className="member-group-tabs" aria-label="Connection preference categories">{GROUPS.map(g=><button type="button" aria-pressed={group===g.id} className={group===g.id?"active":""} onClick={()=>setGroup(g.id)} key={g.id}>{g.label}</button>)}</div>
  <div className="member-options">{INTENTS.filter(i=>i.group===group).map(i=><label key={i.id}><input type="checkbox" checked={intentIds.includes(i.id)} onChange={e=>setIntentIds(old=>e.target.checked?[...old,i.id]:old.filter(x=>x!==i.id))}/><span>{i.label}</span></label>)}</div>
  </div></details>
  <label className="member-discovery"><input type="checkbox" checked={discoverable} onChange={e=>setDiscoverable(e.target.checked)}/><span>Let eligible adults discover my profile after age assurance.</span></label>
  <button className="member-primary" disabled={busy||!online} type="submit">Save profile</button></form>
  {!canMatch&&<p className="member-alert">Full matching stays locked until adult-age assurance is completed through an approved identity provider. Paying a fee cannot replace this check.</p>}
  </section>}
  {tab==="profile"&&availability&&<section className="member-panel member-availability" aria-label="Availability"><div><h2>Availability</h2><p>{availability.available?"Available for introductions.":"Not available for introductions."} Turning it on is free and lasts 24 hours.</p></div><button type="button" className="member-primary" disabled={busy||!online||(!availability.available&&(!canMatch||member?.profile?.visibility!=="discovery"))} onClick={()=>void updateAvailability(availability.available?"pause":"start")}>{availability.available?"Pause availability":"I’m available"}</button></section>}
  {tab==="profile"&&<section className="member-panel member-account"><h2>Account</h2>{blocking.managed&&<BlockingSettings items={blocking.items} headers={authHeaders(init)} reporting={reportsEnabled} onChange={()=>void refreshBlocks()}/>}<NotificationPreference init={init}/>{init&&web.enabled&&<OpenWebsite init={init}/>}
  {!init&&(web.signedIn||emailWeb.signedIn)&&<button type="button" className="member-secondary" onClick={()=>void (web.signedIn?telegramWeb("logout"):emailAction("logout")).then(()=>location.reload()).catch(e=>setStatus(e.message))}>Sign out</button>}
  <a className="member-secondary" href="/safety">Safety and privacy</a></section>}
  {tab==="discover"&&<section className="member-panel experience-enter"><p className="member-kicker">FIND SOMEONE</p><h2>Discover</h2><p className="member-note">Find people looking for the same kind of connection.</p>{!canMatch&&<p className="member-alert">Complete age verification before searching. <button type="button" className="member-inline" onClick={()=>navigate("profile")}>Go to profile</button></p>}
   <form className="member-form" onSubmit={search}><label>Connection type<select value={targetIntent} onChange={e=>setTargetIntent(e.target.value)}>{GROUPS.map(g=><optgroup key={g.id} label={g.label}>{INTENTS.filter(i=>i.group===g.id).map(i=><option key={i.id} value={i.id}>{i.label}</option>)}</optgroup>)}</select></label>
   <div className="member-two"><label>City<input required value={searchCity} onChange={e=>setSearchCity(e.target.value)} maxLength={60}/></label><label>Age from<input type="number" min={18} max={99} value={minAge} onChange={e=>setMinAge(Number(e.target.value))}/></label></div><label>Age to<input type="number" min={18} max={99} value={maxAge} onChange={e=>setMaxAge(Number(e.target.value))}/></label>
   <p className="member-note">Search credits: <strong>{credit}</strong>. Connection fee at launch: <strong>{selectedIntent?(selectedIntent.feeNgn===null?"Price not set yet":fmt(selectedIntent.feeNgn)):"—"}</strong>. No payment is due now. Searches cost 5 free credits only when results are found.</p><button className="member-primary" disabled={!canMatch||busy||!online}>Find compatible people</button></form>
   {searchState==="loading"&&<Notice kind="loading" title="Looking for compatible profiles…"/>}
   {searchState==="ready"&&!results.length&&<Notice kind="empty" title="No matching profiles yet" detail="Try a nearby city or a wider age range."/>}
   {searchState==="error"&&<Notice kind="error" title="We couldn’t confirm this search." detail="No search was repeated automatically. Check your connection and credit balance before trying again."/>}
   <div className="member-results">{results.map(r=><article key={r.id}><h3>{r.name}, {r.age}</h3><p>{r.city} · {r.identityStatus==="verified"?"Identity verified":"Identity not verified"}</p><p>{r.bio}</p><button type="button" disabled={!canMatch||busy||!online} onClick={()=>void requestIntro(r)}>Express interest</button>{reportsEnabled&&<ReportProfile memberId={r.id} headers={authHeaders(init)}/>} {blocking.enabled&&<BlockMember target={{memberId:r.id}} headers={authHeaders(init)} onConfirmed={()=>onBlocked(r.id)}/>}</article>)}</div>
  </section>}
  {tab==="requests"&&<section className="member-panel experience-enter"><p className="member-kicker">YOUR CONNECTIONS</p><h2>Requests</h2><p className="member-note">This screen tracks requests only. Contact release and payment are disabled until consent and checkout integrations are ready.</p>
    {!canMatch?<p className="member-note">Verify your age to send or receive connection requests.</p>:requestStateStatus==="loading"?<p role="status">Loading requests…</p>:requestStateStatus==="error"?<p role="alert">Couldn’t load requests. <button type="button" className="member-inline" onClick={()=>void loadRequests()}>Try again</button></p>:requests.length?requests.map(r=><div className="member-request" key={r.id}><strong>{INTENTS.find(i=>i.id===r.intent_id)?.label||r.intent_id}</strong>{Date.parse(r.expires_at)>Date.now()&&r.direction==="received"&&r.state==="requested"&&<div><button type="button" disabled={busy||!online} onClick={()=>void decideIntro(r.id,"accept")}>Accept interest</button> <button type="button" disabled={busy||!online} onClick={()=>void decideIntro(r.id,"decline")}>Decline</button></div>}{Date.parse(r.expires_at)>Date.now()&&r.direction==="sent"&&["requested","both_accepted"].includes(r.state)&&<button type="button" disabled={busy||!online} onClick={()=>void decideIntro(r.id,"cancel")}>Withdraw interest</button>}{Date.parse(r.expires_at)>Date.now()&&r.direction==="received"&&r.state==="both_accepted"&&<button type="button" disabled={busy||!online} onClick={()=>void decideIntro(r.id,"withdraw")}>Withdraw interest</button>}{Date.parse(r.expires_at)>Date.now()&&r.direction==="sent"&&r.state==="both_accepted"&&<button type="button" disabled={busy||!online} onClick={()=>void reviewFee(r.id)}>Review connection fee</button>}<span>{r.direction==="received"?"Received":"Sent"} · {requestState[r.state]??"In progress"}</span>{blocking.enabled&&<BlockMember target={{connectionId:r.id}} headers={authHeaders(init)} onConfirmed={()=>onBlocked(undefined,r.id)}/>}</div>):<p className="member-note">No introductions yet.</p>}
   </section>}
  </div></>}
  <div className="member-install-region"><InstallEmorva/></div>
  <footer className="member-footer">Emorva · Adults 18+ · Privacy by design · <a href="/">Home</a></footer>
 </main>;
}
