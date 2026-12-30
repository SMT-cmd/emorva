import WhatsAppGroup from "./WhatsAppGroup";
import {ProgressTracker} from "./Journeys";
import {AgeQueue} from "./AgeAssurance";
import {CompletionDialog} from "./CompletionDialog";
import {TaskHeading,TaskProgress} from "./TaskJourney";
import {allocationStage} from "../shared/task-journey";
import {emailSigninHref} from "../shared/app-navigation";
import {FounderApplications,FounderApplicationReview,type ApplicationRecord} from "./FounderApplications";
import AgentPayoutSetup from "./AgentPayoutSetup";
import {applicationReviewHash,applicationReviewId} from "../shared/founder-review";
import {BootState,Ambient,AppHelp,ReconnectNotice} from "./AppChrome";
import AccessDock from "./AccessDock";
import {telegramSigninLink} from "./TelegramWebSignin";
import {ShareLink,agentApplicationLink} from "./ReferralLink";
import "./agent-application.css";
import StaffAccessPanel from "./StaffAccessPanel";
import FounderCashPricing from "./FounderCashPricing";
import CommunityStudio from "./CommunityStudio";
import "./community.css";
import FounderMemberDirectory from "./FounderMemberDirectory";
import {TelegramAccountLinkSettings} from "./TelegramAccountLink";
import {NetworkNotice,Notice,readAccountJson,useOnline} from "./ExperienceState";
import {useEffect,useRef,useState,type FormEvent} from "react";
import "./connection-desk.css";
import "./founder-desk.css";
type GoogleApi={accounts:{id:{initialize(o:{client_id:string;nonce:string;callback:(reply:{credential?:string})=>void}):void;renderButton(el:HTMLElement,o:{theme:string;size:string;text:string}):void;disableAutoSelect():void}}};
type Agent={id:string;name:string;state:string;stock:number;referralCode:string|null;agentState:string|null};
type Issuance={id:string;agentId:string;agentName:string|null;reference:string;units:number;receivedKobo:number;issuedAt:string;kind?:"founder_fulfilment"|"stock"};
type Workspace={directConnections?:boolean;founderCredits?:{founder:boolean;unlimited:boolean};funding?:{total:number;assigned:number};pendingCount?:number;firstPending?:ApplicationRecord|null;agents:Agent[];allocationAgents?:Agent[];issuance?:Issuance[];founderId:string;agencyEnabled:boolean;canIssue:boolean;issuedRateKobo?:number;founderDirect?:boolean};
type FundingRequest={id:string;units:number;agentId:string;agentName:string;memberName:string;stock:number;assignedToFounder:number;createdAt:string;receiptId:string|null;state:"pending"|"fulfilled"|"cancelled"|"unavailable"};
type FundingPage={total:number;page:number;requests:FundingRequest[]};
type Allocation={agent:Agent;units:number;requestId:string};
type AllocationReceipt={id:string;reference:string;units:number};
class FounderRequestError extends Error{
 constructor(message:string,readonly status:number){super(message);}
}
const counts=new Intl.NumberFormat("en-NG");
const money=new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN"});
const issuanceDate=new Intl.DateTimeFormat("en-NG",{dateStyle:"medium",timeStyle:"short",timeZone:"UTC"});
const agentStatus:Record<string,string>={approved:"Approved",pending:"Awaiting review",declined:"Declined",active:"Active",suspended:"Suspended"};
const dateLabel=(value:string)=>{
 const date=new Date(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)?value.replace(" ","T")+"Z":value);
 return Number.isNaN(date.getTime())?value:issuanceDate.format(date)+" UTC";
};
const dockPaths={
 today:"M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z",
 fund:"M3 7h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 7l12-3v3m2 6h2",
 allocate:"M16 20v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0m6 4v6m-3-3h6",
 team:"M12 3l8 3v6c0 4.5-3.5 7.5-8 9-4.5-1.5-8-4.5-8-9V6zM9 12l2 2 4-4",
};
function DockIcon({name}:{name:keyof typeof dockPaths}){
 return <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={dockPaths[name]}/></svg>;
}
function google():GoogleApi|undefined{return (window as Window&{google?:GoogleApi}).google;}
function loadGoogle(){
 if(google())return Promise.resolve();
 return new Promise<void>((resolve,reject)=>{
  const script=document.createElement("script");script.src="https://accounts.google.com/gsi/client";script.async=true;
  script.addEventListener("load",()=>resolve(),{once:true});script.addEventListener("error",()=>reject(new Error("Google sign-in could not load.")),{once:true});
  document.head.appendChild(script);
 });
}
async function api(path:string,body?:object,signal?:AbortSignal){
 try{return await readAccountJson<Record<string,unknown>>(path,body?{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body),signal}:{signal,cache:"no-store"});}catch(error){if(error instanceof Error&&"status" in error&&typeof error.status==="number")throw new FounderRequestError(error.message,error.status);throw error;}
}
const teamViews=[
 ["founder-applications","Applications"],["founder-agents","Agents"],["founder-links","Links"],["founder-issuance","History"],["founder-staff","Staff"],["founder-cash-pricing","Cash pricing"],["founder-own-agent","My agent"]
] as const;
const founderViews=new Set(["founder-stock","founder-funding","founder-member-requests","founder-members","founder-account",...teamViews.map(([id])=>id)]);
const getFounderView=()=>location.hash.startsWith("#founder-application=")?"founder-application":founderViews.has(location.hash.slice(1))?location.hash.slice(1):"founder-today";
const pageSize=5;
function FounderRecordsPager({count,page,onMove,label}:{count:number;page:number;onMove:(page:number)=>void;label:string}){
 const pages=Math.max(1,Math.ceil(count/pageSize));
 if(pages<2)return null;
 return <nav className="founder-pager" aria-label={label}>
  <button type="button" className="founder-light-action" disabled={page===0} onClick={()=>onMove(page-1)}>Previous</button>
  <span role="status">Page {page+1} of {pages}</span>
  <button type="button" className="founder-light-action" disabled={page>=pages-1} onClick={()=>onMove(page+1)}>Next</button>
 </nav>;
}
export default function FounderDesk(){
 const [note,setNote]=useState("Checking founder sign-in…"),[data,setData]=useState<Workspace|null>(null);
 const [reviewId,setReviewId]=useState(()=>applicationReviewId(location.hash));
 const [view,setView]=useState(getFounderView),[agentPage,setAgentPage]=useState(0),[historyPage,setHistoryPage]=useState(0);
 useEffect(()=>{
  let frame=0;
  const onView=()=>{
   const next=getFounderView();setView(next);setReviewId(applicationReviewId(location.hash));
   cancelAnimationFrame(frame);
   frame=requestAnimationFrame(()=>{
    document.getElementById(next)?.focus({preventScroll:true});
    window.scrollTo(0,0);
   });
  };
  window.addEventListener("hashchange",onView);
  return ()=>{cancelAnimationFrame(frame);window.removeEventListener("hashchange",onView);};
 },[]);
 const [fundingSearch,setFundingSearch]=useState(""),[fundingStatus,setFundingStatus]=useState("pending");
 const [fundingPage,setFundingPage]=useState(0),[fundingData,setFundingData]=useState<FundingPage|null>(null),[fundingError,setFundingError]=useState(""),[fundingRetry,setFundingRetry]=useState(0);
 useEffect(()=>{
  if(view!=="founder-member-requests"||!data)return;
  const controller=new AbortController();setFundingData(null);setFundingError("");
  const timer=window.setTimeout(()=>void api("/api/founder-workspace?"+new URLSearchParams({fundingPage:String(fundingPage),fundingQuery:fundingSearch.trim(),fundingStatus}),undefined,controller.signal).then(result=>{if(!controller.signal.aborted)setFundingData(result as unknown as FundingPage);}).catch(error=>{if(!controller.signal.aborted)setFundingError(error instanceof Error?error.message:"Unable to load requests.");}),fundingSearch?250:0);
  return ()=>{window.clearTimeout(timer);controller.abort();};
 },[view,data,fundingPage,fundingRetry,fundingSearch,fundingStatus]);
 const [busy,setBusy]=useState(false),[name,setName]=useState("");
 const [query,setQuery]=useState(""),[agent,setAgent]=useState<Agent|null>(null),[units,setUnits]=useState("");
 const [search,setSearch]=useState<{query:string;agents:Agent[];error?:string}|null>(null),[searchAttempt,setSearchAttempt]=useState(0);
 const [allocating,setAllocating]=useState(false),[pending,setPending]=useState<Allocation|null>(null);
 const [reviewAllocation,setReviewAllocation]=useState(false);
 const allocationStep=allocationStage(!!agent,reviewAllocation,!!pending);
 const [allocationError,setAllocationError]=useState(""),[lastReceipt,setLastReceipt]=useState<{receipt:AllocationReceipt;agentName:string}|null>(null);
 const [allocationCelebration,setAllocationCelebration]=useState(false);
 useEffect(()=>{if(view!=="founder-stock")setAllocationCelebration(false);},[view]);
 const submitLock=useRef(false),amountInput=useRef<HTMLInputElement|null>(null),searchInput=useRef<HTMLInputElement|null>(null);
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
 const searchTerm=query.trim();
 const founderId=data?.founderId;
 const rateKobo=data?.issuedRateKobo;
 const hasRate=typeof rateKobo==="number"&&Number.isSafeInteger(rateKobo)&&rateKobo>0;
 const canIssue=data?.canIssue===true&&hasRate;
 const allocationKey=founderId?"emorva.founder.pending-allocation:"+founderId:null;
 useEffect(()=>{
  if(!allocationKey)return;
  try{
   const saved=JSON.parse(sessionStorage.getItem(allocationKey)??"null") as Allocation|null;
   if(saved?.agent?.id&&saved.agent.id!==founderId&&saved.agent.agentState==="active"&&saved.requestId&&Number.isSafeInteger(saved.units)&&saved.units>0&&saved.units<=1000000){
    setPending(saved);setAgent(saved.agent);setUnits(String(saved.units));setAllocationError("Check the previous allocation here before starting another.");
   }
  }catch{ /* A blocked browser storage setting does not disable the workspace. */ }
 },[allocationKey,founderId]);
 const savePending=(attempt:Allocation|null)=>{
  setPending(attempt);
  if(!allocationKey)return;
  try{
   if(attempt)sessionStorage.setItem(allocationKey,JSON.stringify(attempt));
   else sessionStorage.removeItem(allocationKey);
  }catch{ /* The current tab can still retry the same request. */ }
 };
 useEffect(()=>{
  if(!canIssue||agent||searchTerm.length<2||!online)return;
  const controller=new AbortController();
  const timer=window.setTimeout(()=>{
   void (async()=>{
    try{
     const result=await api("/api/founder-workspace?agentSearch="+encodeURIComponent(searchTerm),undefined,controller.signal) as unknown as Workspace;
     if(!controller.signal.aborted)setSearch({query:searchTerm,agents:(result.allocationAgents??[]).filter(a=>a.id!==founderId&&a.agentState==="active")});
    }catch{
     if(!controller.signal.aborted)setSearch({query:searchTerm,agents:[],error:"Couldn’t search for agents."});
    }
   })();
  },220);
  return ()=>{window.clearTimeout(timer);controller.abort();};
 },[agent,canIssue,founderId,online,searchAttempt,searchTerm]);
 const act=async(body:object)=>{
  if(busy||!online)return;setBusy(true);try{await api("/api/founder-workspace",body);await workspace();setNote("Saved.");}catch(e){setNote(e instanceof Error?e.message:"Unable to save.");}finally{setBusy(false);}
 };
 const unitCount=Number(units);
 const validUnits=/^\d+$/.test(units)&&Number.isSafeInteger(unitCount)&&unitCount>0&&unitCount<=1000000;
 const issue=(ev:FormEvent)=>{
  ev.preventDefault();
  if(!canIssue||!online||submitLock.current||!agent||agent.id===founderId||!validUnits)return;
  if(allocationStep!=="review"){setReviewAllocation(true);return;}
  submitLock.current=true;
  const attempt=pending??{agent,units:unitCount,requestId:crypto.randomUUID()};
  savePending(attempt);setAllocating(true);setAllocationError("");setLastReceipt(null);
  void (async()=>{
   try{
    const result=await api("/api/founder-workspace",{action:"allocate",agentId:attempt.agent.id,units:attempt.units,requestId:attempt.requestId,paymentRecorded:true});
    const receipt=result.receipt as AllocationReceipt|undefined;
    if(!receipt?.id||!receipt.reference||receipt.units!==attempt.units)throw new Error("The server did not confirm the receipt.");
    savePending(null);setAgent(null);setQuery("");setSearch(null);setUnits("");setReviewAllocation(false);
    setLastReceipt({receipt,agentName:attempt.agent.name});setAllocationCelebration(getFounderView()==="founder-stock");
    try{await workspace();}catch{ /* A confirmed receipt stays visible even if the history cannot refresh. */ }
   }catch(error){
    if(error instanceof FounderRequestError&&error.status>=400&&error.status<500&&error.status!==408&&error.status!==429){
     savePending(null);setAllocationError(error.message);
    }else{
     setAllocationError("Couldn’t confirm the allocation. Retry here to check the same receipt without allocating twice.");
    }
   }finally{submitLock.current=false;setAllocating(false);}
  })();
 };
 const selectAgent=(a:Agent)=>{setReviewAllocation(false);setAgent(a);setAllocationError("");setLastReceipt(null);};
 const changeAgent=()=>{setReviewAllocation(false);setAgent(null);setQuery("");setSearch(null);setAllocationError("");};
 const activeAgents=data?.agents.filter(a=>a.agentState==="active"&&a.id!==data.founderId)??[];
 const pendingAgents=data?.agents.filter(a=>a.state==="pending")??[];
 const pendingCount=data?.pendingCount??null;
 const firstPending=data?.firstPending===undefined?pendingAgents[0]:data.firstPending;
 const managedAgents=data?.agents.filter(a=>a.state!=="pending")??[];
 const hasFounderAgent=data?.founderDirect||data?.agents.some(a=>a.id===data.founderId);
 const founderAgent=data?.agents.find(a=>a.id===data.founderId&&a.agentState==="active");
 const founderReferral=founderAgent?.referralCode;
 const teamView=teamViews.some(([id])=>id===view)||view==="founder-application";
 const currentAgentPage=Math.min(agentPage,Math.max(0,Math.ceil(managedAgents.length/pageSize)-1));
 const currentHistoryPage=Math.min(historyPage,Math.max(0,Math.ceil((data?.issuance?.length||0)/pageSize)-1));
 if(!data)return <main className="connection-desk founder-desk flagship-workspace app-access-screen" id="founder-top" tabIndex={-1}><Ambient/>
  <div className="app-access-stage">
   <a className="founder-brand app-entry-brand" href="/" aria-label="Emorva home"><img src="/assets/emorva-mark.png" alt="" width="38" height="38"/>Emorva</a>
   <div className="app-entry-heading"><p className="flagship-kicker">Private access</p><h1>Founder workspace</h1></div>
   <NetworkNotice/><ReconnectNotice/>
   <section className="desk-panel founder-access" aria-label="Founder access">
   {booting?<BootState title="Checking founder access…"/>:loadFailed?<Notice kind="error" title="Couldn’t open the founder workspace." detail={note} onRetry={()=>setProbe(n=>n+1)} disabled={!online}/>:<p className="founder-access-note" role="status">{note}</p>}
   <div ref={mount} className="founder-google"/>
   {provider==="telegram"&&<a className="desk-primary founder-access-link" href={telegramSigninLink}>Open Emorva in Telegram</a>}
   {provider==="supabase"&&<a className="desk-primary founder-access-link" href={emailSigninHref("/founder"+location.hash,"founder")}>Sign in with email</a>}
  </section>
  </div>
  <AccessDock homeHref="/app"/>
 </main>;
 return <main className="connection-desk founder-desk flagship-workspace" id="founder-top" tabIndex={-1}><Ambient/>
  <header className="founder-top">
   <a className="founder-brand" href="#founder-today" aria-label="Founder home"><img src="/assets/emorva-mark.png" alt="" width="32" height="32"/>Emorva<span aria-hidden="true">.</span></a>
   {data&&<div className="desk-actions"><button type="button" onClick={()=>{void api("/api/founder-signin",{action:"logout"}).then(()=>window.location.reload()).catch(e=>setNote(String(e.message)));}}>Sign out</button></div>}
   {data&&<a href="/crown?manage=1">Crown</a>}<AppHelp homeHref="/founder#founder-today"/>
  </header>
  <NetworkNotice/><ReconnectNotice/>
  <div className="desk-hero founder-heading founder-compact-heading">
   {view==="founder-today"&&<p className="desk-eyebrow">Private workspace</p>}
   <h1>{view==="founder-today"?"Founder workspace":view==="founder-application"?"Agent review":view==="founder-stock"?"Fund agents":view==="founder-funding"?"Funding":view==="founder-member-requests"?"Member requests":view==="founder-members"?"Members":view==="founder-account"?"Account":teamViews.find(([id])=>id===view)?.[1]??"Founder workspace"}</h1>
  </div>
   <section id="founder-today" className="founder-view" hidden={view!=="founder-today"} tabIndex={-1}>
   {view==="founder-today"&&<><CommunityStudio/><AgeQueue/><nav className="founder-actions" aria-label="Switch workspace"><a className="founder-action" href="/app">Member home</a><a className="founder-action" href="/app/credits?from=founder#agent-sharing">My agent links</a></nav><WhatsAppGroup/><ProgressTracker/></>}
   <section className="flagship-priority founder-pending-priority" aria-labelledby="founder-priority-heading">
    <p className="flagship-kicker">Needs your attention</p>
    <h2 id="founder-priority-heading">Pending applications <span>{pendingCount===null?"—":counts.format(pendingCount)}</span></h2>
    <p>{firstPending?`Next: ${firstPending.name}`:pendingCount===0?"No applications awaiting a decision.":"Open the application queue to check the latest count."}</p>
    <a className="flagship-primary" href={firstPending?applicationReviewHash(firstPending.id):"#founder-applications"}>{firstPending?"Review next application":"Open applications"}</a>
    {firstPending&&<a className="app-back-link" href="#founder-applications">View all applications</a>}
   </section>
   <nav className="founder-home-actions" aria-label="Founder tasks">
    {!data.directConnections&&<><a href="#founder-funding"><DockIcon name="fund"/>Funding</a><a href="/app/credits?from=founder#your-wallet">My wallet</a></>}
    <a href="#founder-members"><DockIcon name="team"/>Members</a><a href="#founder-account">Account</a><a href="#founder-agents"><DockIcon name="team"/>Manage agents</a>{!data.directConnections&&<a href="#founder-stock"><DockIcon name="allocate"/>Fund agents</a>}
    <a href="#founder-links">Onboarding links</a><a href="#founder-issuance">History</a><a href="#founder-staff">Staff access</a>
   </nav>
   <section className="founder-overview" aria-labelledby="founder-overview-title">
    <div className="founder-overview-heading"><h2 id="founder-overview-title">At a glance</h2><span>From the agents shown here</span></div>
    <dl className="founder-metrics">
     <div><dt>Awaiting review</dt><dd>{pendingCount===null?"Unavailable":counts.format(pendingCount)}</dd></div>
     <div><dt>Active agents</dt><dd>{counts.format(activeAgents.length)}</dd></div>
     <div className="founder-metric-status"><dt>{data.directConnections?"Connection billing":"Live stock issuance"}</dt><dd>{data.directConnections?"Direct checkout":data.canIssue?"Enabled":"Off"}</dd></div>
    </dl>
   </section>
   </section>
   {view!=="founder-today"&&view!=="founder-application"&&view!=="founder-applications"&&<a className="app-back-link" href="#founder-today">← Back to Home</a>}
   {view==="founder-members"&&<FounderMemberDirectory/>}
   {view==="founder-account"&&<section id="founder-account" className="task-surface" tabIndex={-1}><h2>Founder account</h2><p className="member-note">Manage your account independently of personal matchmaking verification.</p><TelegramAccountLinkSettings/></section>}
   {view==="founder-applications"&&<FounderApplications onRefresh={workspace}/>}
   {view==="founder-application"&&(reviewId?<FounderApplicationReview key={reviewId} id={reviewId} onRefresh={workspace}/>:<section className="desk-panel"><Notice kind="missing" title="Application not found"/><a className="desk-primary" href="#founder-applications">Back to applications</a></section>)}
   {teamView&&view!=="founder-application"&&view!=="founder-applications"&&<nav className="founder-team-tabs" aria-label="Team sections">
    {teamViews.filter(([id])=>id!=="founder-own-agent"||!hasFounderAgent||data.agencyEnabled).map(([id,label])=><a key={id} href={"#"+id} aria-current={view===id?"page":undefined}>{label}</a>)}
   </nav>}
   <div role="status">{note&&<p className="desk-feedback">{note}</p>}</div>
   {view==="founder-funding"&&<section id="founder-funding" className="task-surface" tabIndex={-1} aria-labelledby="founder-funding-title">
    <h2 id="founder-funding-title">Founder credits</h2>
    <p className="credits-balance"><strong>{data.canIssue?"Unlimited":"Paused"}</strong><span>Founder issuance capacity</span></p><p>Personal credits: <strong>{data.founderCredits?.unlimited?"Unlimited":"Not active for this account"}</strong></p>
    <p>Issue member credits and agent stock independently of your personal wallet. Existing receipt and eligibility rules apply.</p>
    <nav className="task-menu" aria-label="Funding tasks">
     <a href="#founder-member-requests"><span>Fund members{data.funding?` · ${counts.format(data.funding.total)} pending`:""}</span></a>
     <a href={data.agencyEnabled&&data.founderDirect?"/app/credits?from=founder#agent-workspace":"#founder-own-agent"}>My assigned requests</a>
     <a href="#founder-stock">Fund agents</a>
     <a href="/app/credits?from=founder#your-wallet">My wallet</a>
     <a href="#founder-issuance">Issuance history</a>
     <a href="/app?view=home">Open my member account</a>
    </nav>
    {data.funding&&data.funding.total>data.funding.assigned&&<p className="member-note">{counts.format(data.funding.total-data.funding.assigned)} pending requests are assigned to other agents. Fund their agent stock where necessary; each assigned agent confirms their own member requests.</p>}
    {!data.agencyEnabled&&<Notice kind="locked" title="Member funding is unavailable" detail="The existing member funding switch is off."/>}
   </section>}
   {view==="founder-member-requests"&&<section id="founder-member-requests" className="task-surface" tabIndex={-1}>
    <a className="app-back-link" href="#founder-funding">← Back to funding</a>
    <h2>Member top-ups</h2><p>Fund your assigned members directly. For another agent's request, allocate stock to that agent; their verified fulfilment remains required.</p>
    <label>Search requests<input type="search" value={fundingSearch} maxLength={100} placeholder="Member, agent, request code or receipt" onChange={e=>{setFundingData(null);setFundingSearch(e.target.value);setFundingPage(0);}}/></label>
    <label>Show<select value={fundingStatus} onChange={e=>{setFundingData(null);setFundingStatus(e.target.value);setFundingPage(0);}}><option value="pending">Pending</option><option value="all">All requests</option></select></label>
    {fundingError?<Notice kind="error" title="Requests could not be loaded" detail={fundingError} onRetry={()=>setFundingRetry(n=>n+1)}/>:!fundingData?<Notice kind="loading" title="Loading member requests…"/>:!fundingData.requests.length?<Notice kind="empty" title={fundingSearch?"No matching top-ups.":"No member top-ups to show."}/>:<>
     <p role="status">{counts.format(fundingData.total)} {fundingStatus==="pending"?"pending ":""}requests</p>
     <div className="founder-records">{fundingData.requests.map(r=><article className="desk-entry founder-record" key={r.id}><div><strong>{r.memberName} · {counts.format(r.units)} credits</strong><small>{r.agentName} · {{pending:"Pending",fulfilled:"Fulfilled",cancelled:"Cancelled",unavailable:"Unavailable"}[r.state]} · {dateLabel(r.createdAt)}</small><small>Request code <code style={{overflowWrap:"anywhere"}}>{r.id}</code></small>{r.receiptId&&<small>Receipt <code style={{overflowWrap:"anywhere"}}>{r.receiptId}</code></small>}</div>
      {r.state!=="pending"?null:r.assignedToFounder?<a className="founder-light-action" href={"/app/credits?from=founder&request="+encodeURIComponent(r.id)+"#agent-workspace"}>Review member</a>:<button type="button" className="founder-light-action" onClick={()=>{if(!pending&&!allocating){selectAgent({id:r.agentId,name:r.agentName,stock:r.stock,agentState:"active",state:"approved",referralCode:null});setUnits("");}location.hash="founder-stock";}}>Fund agent</button>}
     </article>)}</div><FounderRecordsPager count={fundingData.total} page={fundingData.page} onMove={setFundingPage} label="Member request pages"/>
    </>}
   </section>}
   <section id="founder-stock" hidden={view!=="founder-stock"} className="desk-panel task-surface" tabIndex={-1} aria-labelledby="founder-stock-title">
    <h2 id="founder-stock-title">Allocate credits</h2>
    {!canIssue?<Notice kind="locked" title="Credit allocation is off." detail="No credits can be allocated right now."/>:
     lastReceipt?null:<form className="founder-stock-form task-form" onSubmit={issue} aria-busy={allocating}>
      <TaskProgress current={allocationStep==="agent"?1:allocationStep==="amount"?2:3} total={3} label="Allocation progress"/>
      <TaskHeading stage={allocationStep} id="founder-allocation-question">{allocationStep==="agent"?"Choose an active agent":allocationStep==="amount"?"How many credits?":"Review allocation"}</TaskHeading>
      <fieldset disabled={allocating||!online}>
       {allocationStep==="agent"&&<div className="founder-stock-agent task-fields">
        {agent?<div className="founder-chosen-agent">
         <div><span>Selected agent</span><strong>{agent.name}</strong></div>
         <button type="button" className="founder-light-action" disabled={!!pending} onClick={changeAgent}>Change</button>
        </div>:<>
         <label htmlFor="founder-agent-query">Find an agent</label>
         <input ref={searchInput} id="founder-agent-query" type="search" autoComplete="off" maxLength={60} value={query}
          placeholder="Search by name" aria-describedby="founder-agent-results" onChange={e=>{setQuery(e.target.value);setSearch(null);setLastReceipt(null);setAllocationError("");}}/>
         <div id="founder-agent-results" className="founder-search-note" role="status">
          {searchTerm.length<2?"Enter at least two characters.":!online?"Reconnect to search.":search?.query!==searchTerm?"Searching…":search.error?"":search.agents.length===0?"No active agents match.":search.agents.length+" agent"+(search.agents.length===1?"":"s")+" found. Choose one below."}
         </div>
         {search?.query===searchTerm&&search.error&&<p className="founder-search-error" role="alert">{search.error} <button type="button" className="founder-light-action" onClick={()=>{setSearch(null);setSearchAttempt(n=>n+1);}}>Try again</button></p>}
         {search?.query===searchTerm&&search.agents.length>0&&
          <ul className="founder-agent-results" aria-label="Matching agents">
           {search.agents.map(a=><li key={a.id}><button type="button" onClick={()=>selectAgent(a)}><strong>{a.name}</strong><small>{counts.format(a.stock)} credits in stock</small></button></li>)}
          </ul>}
        </>}
       </div>}
       {allocationStep==="amount"&&<div className="founder-stock-amount task-fields">
        <p>Allocating to <strong>{agent?.name}</strong></p>
        <label htmlFor="founder-stock-units">Credit amount</label>
        <input ref={amountInput} id="founder-stock-units" required type="number" inputMode="numeric" min="1" max="1000000" step="1" placeholder="e.g. 30,000" value={units}
         readOnly={!!pending} aria-describedby="founder-stock-price" onChange={e=>{setUnits(e.target.value);setAllocationError("");setLastReceipt(null);}}/>
        <div id="founder-stock-price" className="founder-search-note">{validUnits?"Payment to record: ":""}<strong>{validUnits?money.format(unitCount*(rateKobo??0)/100):"Enter credits to see the price"}</strong></div>
        <div className="task-actions"><button type="button" className="member-secondary" onClick={changeAgent}>Back</button><button className="desk-primary" disabled={!agent||!validUnits}>Review allocation</button></div>
       </div>}
       {allocationStep==="review"&&<div className="founder-stock-submit task-fields">
        <dl className="task-summary"><div><dt>Agent</dt><dd>{agent?.name}</dd></div><div><dt>Credits</dt><dd>{counts.format(unitCount)}</dd></div><div><dt>Payment to record</dt><dd>{money.format(unitCount*(rateKobo??0)/100)}</dd></div></dl>
        <p>Only allocate after you’ve received the payment. The receipt is saved automatically.</p>
        <div className="task-actions">{!pending&&<button type="button" className="member-secondary" onClick={()=>setReviewAllocation(false)}>Back</button>}<button className="desk-primary" disabled={!agent||!validUnits}>{allocating?"Allocating…":pending?"Retry allocation":"Record payment and allocate"}</button></div>
       </div>}
      </fieldset>
     </form>}
    {allocationError&&<p className="founder-allocation-message" role="alert">{allocationError}</p>}
    {allocating&&<Notice kind="saving" title="Recording allocation…"/>}
    {lastReceipt&&<div className="founder-allocation-message founder-allocation-success">
     <h3>{counts.format(lastReceipt.receipt.units)} credits allocated to {lastReceipt.agentName}.</h3>{view==="founder-stock"&&!allocating&&allocationCelebration&&<CompletionDialog title="Credits allocated" detail={`${counts.format(lastReceipt.receipt.units)} credits allocated to ${lastReceipt.agentName}.`} onDismiss={()=>setAllocationCelebration(false)}/>}
     <span>Receipt <code>{lastReceipt.receipt.reference}</code> · <a href="#founder-issuance">View history</a></span><button className="desk-primary" type="button" onClick={()=>setLastReceipt(null)}>New allocation</button>
    </div>}
   </section>
   <section id="founder-links" hidden={view!=="founder-links"} className="desk-panel" tabIndex={-1} aria-labelledby="founder-links-title">
    <h2 id="founder-links-title">Share links</h2>
    <div className="founder-links-grid">
     <article><h3>Invite members to my agent account</h3>{founderReferral?<a className="founder-light-action" href={applicationReviewHash(data.founderId)}>View my member onboarding link</a>:<p><a href="#founder-own-agent">Open My agent</a> to enable your agent profile and get your personal link.</p>}</article>
     <article><h3>Recruit new agents</h3><ShareLink href={agentApplicationLink} label="Agent application link" description="Send this link to prospective agents. Their application will come to you for review. Approved agents get their own member onboarding link."/></article>
    </div>
   </section>
   <section id="founder-agents" hidden={view!=="founder-agents"} className="desk-panel" tabIndex={-1} aria-labelledby="founder-agents-title">
    <h2 id="founder-agents-title">Manage agents</h2><a className="app-back-link" href="#founder-applications">Pending applications</a>
    {!managedAgents.length&&<Notice kind="empty" title="No decided applications yet" detail="Approved and declined applications will appear here."/>}
    <div className="founder-records">
     {managedAgents.slice(currentAgentPage*pageSize,(currentAgentPage+1)*pageSize).map(a=><article className="desk-entry founder-record" key={a.id}>
      <div><strong>{a.name}</strong><small>{a.id===data.founderId&&data.founderDirect?"Can issue credits directly":counts.format(a.stock)+" credits in stock"}</small></div>
      <span className="founder-tag" data-state={a.state}>{agentStatus[a.state]??a.state}</span>

    {a.state==="approved"&&<a className="founder-light-action" href={applicationReviewHash(a.id)}>View agent &amp; link</a>}
     </article>)}
    </div>
    <FounderRecordsPager count={managedAgents.length} page={currentAgentPage} onMove={setAgentPage} label="Agent pages"/>
    {view==="founder-agents"&&<AgentPayoutSetup founder/>}
   </section>
   <section id="founder-issuance" hidden={view!=="founder-issuance"} className="desk-panel" tabIndex={-1} aria-labelledby="founder-issuance-title">
    <h2 id="founder-issuance-title">Recent stock issuance</h2>
    {!data.issuance?.length?<Notice kind="empty" title="No issuance recorded."/>:<div className="founder-records">{data.issuance.slice(currentHistoryPage*pageSize,(currentHistoryPage+1)*pageSize).map(item=><article className="desk-entry founder-record founder-receipt" key={item.id}>
     <div><strong>{item.agentName||item.agentId}</strong><small>Receipt <code>{item.reference}</code></small><small>{dateLabel(item.issuedAt)}</small></div>
     <div><strong>{counts.format(item.units)} units</strong><small>{item.kind==="founder_fulfilment"?"Direct founder fulfilment":money.format(item.receivedKobo/100)+" recorded"}</small></div>
    </article>)}</div>}
    <FounderRecordsPager count={data.issuance?.length||0} page={currentHistoryPage} onMove={setHistoryPage} label="Stock history pages"/>
   </section>
   <div id="founder-cash-pricing" tabIndex={-1} hidden={view!=="founder-cash-pricing"}>{view==="founder-cash-pricing"&&<FounderCashPricing/>}</div>
   <div id="founder-staff" tabIndex={-1} hidden={view!=="founder-staff"}>{view==="founder-staff"&&<StaffAccessPanel/>}</div>
   {(!hasFounderAgent||data.agencyEnabled)&&<section id="founder-own-agent" hidden={view!=="founder-own-agent"} tabIndex={-1} className="desk-panel founder-own-agent" aria-labelledby="founder-own-agent-title">
    <h2 id="founder-own-agent-title">My agent workspace</h2>
    {data.founderDirect&&!data.directConnections&&<p>You can fund your members directly. You don’t need to allocate credits to yourself or carry stock.</p>}
    {!hasFounderAgent&&<form onSubmit={ev=>{ev.preventDefault();void act({action:"enableFounderAgent",name});}}>
     <label>My agent name <input value={name} onChange={ev=>setName(ev.target.value)} required maxLength={60}/></label>
     <button className="desk-primary" disabled={busy||!online}>Enable my agent profile</button>
    </form>}
    {data.agencyEnabled&&<a className="founder-action" href={data.directConnections?"/app/credits?from=founder#agent-sharing":"/app/credits?from=founder#agent-workspace"}>{data.directConnections?"Open agent dashboard":data.founderDirect?"Open member top-ups":"Open agent workspace"}</a>}
   </section>}
  {data&&<nav className="flagship-founder-dock" aria-label="Founder quick navigation">
   <a href="#founder-today" aria-current={view==="founder-today"?"page":undefined}><DockIcon name="today"/>Home</a>
   <a href="#founder-funding" aria-current={view==="founder-funding"||view==="founder-member-requests"?"page":undefined}><DockIcon name="fund"/>Fund</a>
   <a href="#founder-stock" aria-current={view==="founder-stock"?"page":undefined}><DockIcon name="allocate"/>Agents</a>
   <a href="#founder-applications" aria-current={teamView?"page":undefined}><DockIcon name="team"/>Team</a>
   {!data.directConnections&&<a href="/app/credits?from=founder#your-wallet"><DockIcon name="fund"/>Wallet</a>}
  </nav>}
 </main>;
}
