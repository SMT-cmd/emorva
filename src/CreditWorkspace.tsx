import {ReviewInbox} from "./ReviewInbox";
import DashboardMenu from "./DashboardMenu";
import {TaskHeading,TaskProgress} from "./TaskJourney";
import {ActionSheet,CompletionDialog,PendingMoment} from "./CompletionDialog";
import {walletReturn,emailSigninHref} from "../shared/app-navigation";
import AccessDock from "./AccessDock";
import {confirmedCreditAction,type CreditAction} from "../shared/credit-action-confirmation";
import {BootState,Ambient,AppHelp,ReconnectNotice} from "./AppChrome";
import {useEffect,useRef,useState,type FormEvent} from "react";
import {ExperienceError,FailureNotice,NetworkNotice,Notice,readAccountJson,useOnline} from "./ExperienceState";
import "./connection-desk.css";
import "./credits-workspace.css";
import {checkoutConnectionReturn,checkoutWalletContext} from "./CheckoutWalletLink";
import {AgentOnboardingShare,referralSignin,referralToken} from "./ReferralLink";
import AgentContactFields from "./AgentContactFields";
import AgentPayoutSetup from "./AgentPayoutSetup";
import AgentRoster from "./AgentRoster";
import {CompactDock,Pager,useWorkspacePage} from "./CompactWorkspace";
import "./compact-workspace.css";

type Agent={id:string;name:string};
type TopUp={id:string;memberName?:string;createdAt?:string;units:number;state:"requested"|"fulfilled"|"cancelled";receiptId:string|null};
type Charge={state:"charged"|"credits_restored"|"needs_review";receipt:{id:string;units:number;chargedAt:string;founderSponsored?:boolean}};
import type {OnboardingStatus} from "../shared/onboarding-link-status";
type Workspace={
 directConnections?:boolean;
 onboarding?:OnboardingStatus|null;
 agentTelegramAssistant?:{telegramLinked:boolean};
 founderCredits?:{founder:boolean;unlimited:boolean};
 application:{name:string;state:"pending"|"approved"|"declined"}|null;
 currentAgent:{referralCode:string;stock:number;directIssue?:boolean;whatsapp?:string|null;telegram?:string|null}|null;
 selected:{id:string;name:string|null;active:number;contacts?:{whatsapp:string|null;telegram:string|null}}|null;
 agents:Agent[];balance:number;requests:TopUp[];queue:TopUp[];canTopUp:boolean;canFulfil:boolean;
};
const path="/api/credits";
const requestedTopUp=new URLSearchParams(location.search).get("request");
const read=()=>readAccountJson<Workspace>(path+(requestedTopUp?"?request="+encodeURIComponent(requestedTopUp):""),{cache:"no-store"});
function requestDate(value?:string){
 if(!value)return "";
 const date=new Date(value.includes("T")?value:value.replace(" ","T")+"Z");
 return Number.isNaN(date.getTime())?"":new Intl.DateTimeFormat("en-NG",{dateStyle:"medium",timeStyle:"short",timeZone:"Africa/Lagos"}).format(date)+" WAT";
}
const description={requested:"Awaiting fulfilment",fulfilled:"Fulfilled",cancelled:"Cancelled"};
const credits=(n:number)=>n.toLocaleString()+" credits";
function TopUpSummary({item}:{item:TopUp}){
 return <div><strong>{item.memberName?item.memberName+" · ":""}{credits(item.units)}</strong><small>{description[item.state]}{item.createdAt?" · "+requestDate(item.createdAt):""}</small><small>Request code <code style={{overflowWrap:"anywhere"}}>{item.id}</code></small>
  {item.receiptId&&<small>Receipt <code style={{overflowWrap:"anywhere"}}>{item.receiptId}</code></small>}
 </div>;
}

function AgentTelegramAssistant({state}:{state?:Workspace["agentTelegramAssistant"]}){
 if(!state)return null;
 return <div className="referral-share"><h3>EmorvaBot for agents</h3><p>Connect your own Telegram group or channel. Share your personal invitations, preview messages and choose whether to enable automatic welcomes.</p>{state.telegramLinked?<a className="desk-primary" href="https://t.me/EmorvaBot?start=agent" target="_blank" rel="noopener noreferrer">Open my bot assistant</a>:<><p>First link your Telegram account to prove you own this agent profile. Then open the assistant from here.</p><a className="desk-primary" href="/app?view=profile&amp;section=telegram">Link Telegram account</a></>}</div>;
}
export default function CreditWorkspace(){
 const online=useOnline();
 const [founderAccess,setFounderAccess]=useState(false);
 const [data,setData]=useState<Workspace|null>(null),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false);
 const [error,setError]=useState<Error|null>(null),[notice,setNotice]=useState<{title:string;scope:string}|null>(null);
 const [charges,setCharges]=useState<Charge[]|null>(null);
 const [chargeError,setChargeError]=useState("");
 const [chargeLoading,setChargeLoading]=useState(false);
 const [checkout]=useState(()=>checkoutWalletContext(window.location.hash));
 const originReturn=checkout?{href:checkoutConnectionReturn(checkout.connectionId),label:"Back to connection"}:walletReturn(location.search);
 const [agent,setAgent]=useState(""),[units,setUnits]=useState(checkout?.suggested??"");
 const [contacts,setContacts]=useState({whatsapp:"",telegram:""});
 const [onboarding]=useState(()=>referralToken(window.location.search));
 const [selected,setSelected]=useState<TopUp|null>(null),[reference,setReference]=useState(""),[reviewed,setReviewed]=useState(false);
 const [reviewStep,setReviewStep]=useState(0),[hasPayment,setHasPayment]=useState(false);
 const [search,setSearch]=useState(""),[walletSearch,setWalletSearch]=useState(""),[results,setResults]=useState<Workspace|null>(null),[searchError,setSearchError]=useState("");
 const [searchArea,setSearchArea]=useState<"agent"|"wallet">("agent");
 const term=(searchArea==="wallet"?walletSearch:search).trim();
 useEffect(()=>{
  setResults(null);setSearchError("");
  if(!term)return;
  const controller=new AbortController();
  const timer=window.setTimeout(()=>{
   void readAccountJson<Workspace>(path+"?q="+encodeURIComponent(term),{cache:"no-store",signal:controller.signal})
    .then(workspace=>{if(!controller.signal.aborted)setResults(workspace);})
    .catch(()=>{if(!controller.signal.aborted)setSearchError("Search failed. Change your search to try again.");});
  },250);
  return ()=>{window.clearTimeout(timer);controller.abort();};
 },[term,data]);
 const writeLock=useRef(false);
 const clearReview=()=>{setSelected(null);setReviewStep(0);setReference("");setReviewed(false);setHasPayment(false);};
 const focusConsumed=useRef(false);
 const [focusMissing,setFocusMissing]=useState(false);
 useEffect(()=>{
  if(!requestedTopUp||!data||focusConsumed.current)return;
  focusConsumed.current=true;
  const match=data.queue.find(item=>item.id===requestedTopUp&&item.state==="requested");
  if(match&&data.canFulfil)setSelected(match);else setFocusMissing(true);
 },[data]);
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
 async function submit(body:CreditAction,feedback:string){
  if(busy||!online||writeLock.current)return false;
  writeLock.current=true;setBusy(true);setError(null);setNotice(null);const scope=active;
  try{
   const result=await readAccountJson<Partial<Workspace>&{request?:TopUp}>(path,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});
   if(!confirmedCreditAction(body,result))throw new Error("Emorva could not confirm the result. Refresh the workspace before repeating this action.");
   setNotice({title:feedback,scope});
   try{setData(await read());}catch(error){setError(error as Error);}
   return true;
  }catch(error){
   setError(error as Error);
   if(error instanceof ExperienceError&&(error.status===401||error.status===403)){
    try{setData(await read());}catch{setData(null);}
   }
   return false;
  }finally{writeLock.current=false;setBusy(false);}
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
  if(reviewStep!==1||!reviewed||!selected)return;
  const mode=data?.currentAgent?.directIssue&&!hasPayment?"founder_issue":"paid";
  if(await submit({action:"fulfil",requestId:selected.id,mode,...(mode==="paid"?{reference}:{}),reviewed},"Top-up fulfilled."))clearReview();
 }
 const locked=busy||!online||loading;
 const open=data?.requests.find(item=>item.state==="requested");
 const directIssue=Boolean(data?.currentAgent?.directIssue);
 const isFounder=data?.founderCredits?.founder===true;
 useEffect(()=>{
  setFounderAccess(false);
  if(!isFounder||!online)return;
  const controller=new AbortController();
  void readAccountJson<{signedIn?:boolean;provider?:string}>("/api/founder-signin",{cache:"no-store",signal:controller.signal}).then(v=>{if(!controller.signal.aborted)setFounderAccess(v.signedIn===true&&v.provider==="supabase");}).catch(()=>{});
  return()=>controller.abort();
 },[isFounder,online,data]);
 const unlimited=data?.founderCredits?.unlimited===true;
 const waitingCount=data?.queue.filter(item=>item.state==="requested").length??0;
 const showAgentFirst=Boolean(data?.currentAgent)&&!checkout&&!isFounder;
 const agentLanding=showAgentFirst&&!directIssue;
 const approvedAgent=Boolean(data?.currentAgent||data?.application?.state==="approved");
 const pages=[
  {id:"agent-workspace",label:showAgentFirst?"Home":directIssue?"Fund members":"Agent",icon:showAgentFirst?"home" as const:"people" as const},
  {id:"your-wallet",label:"Wallet",icon:"wallet" as const},
  {id:"credit-receipts",label:"Receipts",icon:"receipt" as const},
  ...(approvedAgent?[{id:"agent-sharing",label:"Share",icon:"share" as const}]:[]),
 ];
 const taskPages=[...pages,{id:"wallet-topup",label:"Request top-up",icon:"wallet" as const},{id:"wallet-history",label:"Top-up history",icon:"receipt" as const},...(approvedAgent?[{id:"agent-contacts",label:"Contact details",icon:"people" as const},{id:"agent-settings",label:"Settings",icon:"people" as const},{id:"agent-payout",label:"Payout",icon:"wallet" as const},{id:"agent-members",label:"Members",icon:"people" as const}]:[])];
 const {active,navigate}=useWorkspacePage(taskPages,data?.directConnections&&approvedAgent?"agent-sharing":showAgentFirst?"agent-workspace":"your-wallet");
 useEffect(()=>{
  if(active==="wallet-history"){setSearchArea("wallet");setSearch("");}
  if(active==="agent-workspace"){setSearchArea("agent");setWalletSearch("");}
 },[active]);
 const priorActive=useRef(active);
 useEffect(()=>{setNotice(null);if(priorActive.current==="agent-workspace"&&active!=="agent-workspace")clearReview();priorActive.current=active;},[active]);
 const dockActive=active==="wallet-topup"||active==="wallet-history"?"your-wallet":["agent-contacts","agent-settings","agent-payout"].includes(active)?"agent-sharing":active;
 const founderOrigin=originReturn.href.startsWith("/founder");
 const dockPages=isFounder?[{id:"founder-home",label:"Home",icon:"home" as const,href:"/founder#founder-today"},{...pages[0],label:"Members",icon:"people" as const},{id:"founder-stock",label:"Agents",icon:"people" as const,href:"/founder#founder-stock"},pages[1],pages[2]]:founderOrigin?[{id:"founder-home",label:"Home",icon:"home" as const,href:originReturn.href},{...pages[0],label:"Fund",icon:"people" as const},pages[1],pages[2]]:showAgentFirst?pages:[{id:"member-home",label:"Home",icon:"home" as const,href:"/app"},pages[1],pages[2],pages[0]];
 const [queuePage,setQueuePage]=useState(0),[walletPage,setWalletPage]=useState(0),[receiptPage,setReceiptPage]=useState(0);
 const previewSize=5;
 const lastIndex=(count:number)=>Math.max(0,Math.ceil(count/previewSize)-1);
 const assignedTerm=search.trim(),memberTerm=walletSearch.trim();
 const displayedQueue=assignedTerm?(results?.queue??[]):(data?.queue??[]);
 const displayedRequests=memberTerm?(results?.requests??[]):(data?.requests??[]);
 const clippedQueuePage=Math.min(queuePage,lastIndex(displayedQueue.length));
 const clippedWalletPage=Math.min(walletPage,lastIndex(displayedRequests.length));
 const clippedReceiptPage=Math.min(receiptPage,lastIndex(charges?.length??0));
 const agentWorkspace=data&&(
   <section className="desk-panel compact-pane" id="agent-workspace" tabIndex={-1} hidden={active!=="agent-workspace"}><h2>{isFounder||directIssue?"Fund members":agentLanding?"Member top-ups":"Agent workspace"}</h2>
    {isFounder&&!data.currentAgent?<div className="app-centered-task"><p>Enable your Admin agent profile to receive assigned member top-ups.</p><a className="desk-primary" href="/founder#founder-own-agent">Open my agent profile</a></div>:!data.application?<div className="app-centered-task"><p>Apply to become an agent in three short steps.</p><a className="desk-primary" href="/agents/apply">Apply to become an agent</a></div>:!data.currentAgent&&<p>{data.application.state==="pending"?"Your application is awaiting a decision.":data.application.state==="declined"?"Your application was declined.":"Your application was approved. Check your onboarding eligibility below."}</p>}
    {data.application?.state==="approved"&&!data.currentAgent&&<><AgentOnboardingShare status={data.onboarding} onRefresh={refresh}/><AgentTelegramAssistant state={data.agentTelegramAssistant}/></>}
    {data.currentAgent&&<>
     <p>{data.currentAgent.directIssue?<><strong>Unlimited issuance</strong> · You do not need to purchase stock to fund your assigned members.</>:<><strong>{credits(data.currentAgent.stock)}</strong> available in your stock</>}</p>
     <div className="agent-quick-links"><a className="founder-light-action" href="#agent-sharing" onClick={e=>navigate(e,"agent-sharing")}>Member onboarding link</a><a className="founder-light-action" href="#credit-receipts" onClick={e=>navigate(e,"credit-receipts")}>Receipts</a></div><h3>Assigned top-ups{data.canFulfil?" ("+waitingCount+")":""}</h3>
     {focusMissing&&<Notice kind="info" title="This request is not available for review." detail="It may already be resolved or assigned elsewhere."/>}
     {!data.canFulfil&&<Notice kind="locked" title="Top-up fulfilment is unavailable."/>}
     <label>Search top-ups<input type="search" value={search} maxLength={100} placeholder="Member name, request code or receipt" onChange={event=>{setSearchArea("agent");setSearch(event.target.value);setQueuePage(0);}}/></label>
     {assignedTerm&&<p role="status">{searchError||(!results?"Searching…":results.queue.length?results.queue.length+" matching requests":"No matching requests.")}</p>}
     {data.canFulfil&&!waitingCount&&!assignedTerm&&<Notice kind="empty" title="No top-ups waiting." detail="Share your onboarding link. When an assigned member requests credits, you can fund them here."/>}
     {displayedQueue.slice(clippedQueuePage*previewSize,(clippedQueuePage+1)*previewSize).map(item=><article className="desk-entry" key={item.id}><TopUpSummary item={item}/>
      {item.state==="requested"&&data.canFulfil&&<button type="button" disabled={locked} onClick={()=>{clearReview();setSelected(item);setError(null);}}>Review top-up</button>}
     </article>)}
     {<Pager index={clippedQueuePage} last={lastIndex(displayedQueue.length)} update={setQueuePage} name="Assigned top-up pages"/>}
     {active==="agent-workspace"&&selected&&data.canFulfil&&!busy&&<ActionSheet title="Confirm top-up" onDismiss={clearReview}>
      <form className="member-form task-form" aria-label="Confirm top-up" onSubmit={event=>void fulfil(event)}>
       <TaskProgress current={reviewStep+1} total={2} label="Member top-up review"/>
       <TaskHeading stage={reviewStep} id="funding-question">{reviewStep===0?"Review this top-up":"Ready to confirm?"}</TaskHeading>
       <div className="task-fields" key={reviewStep}>
        <dl className="app-review-summary"><div><dt>Member</dt><dd>{selected.memberName||"Assigned member"}</dd></div><div><dt>Amount</dt><dd>{credits(selected.units)}</dd></div><div><dt>Requested</dt><dd>{requestDate(selected.createdAt)||"Not recorded"}</dd></div><div><dt>Request code</dt><dd style={{overflowWrap:"anywhere"}}>{selected.id}</dd></div></dl>
        {reviewStep===0?<p>This is an assigned member request. Confirm its details before funding the wallet.</p>:<>
         {directIssue&&<label><span><input type="checkbox" checked={hasPayment} onChange={event=>{setHasPayment(event.target.checked);setReviewed(false);}}/> This request was paid outside Emorva.</span></label>}
         {directIssue&&!hasPayment&&<p>Issue Admin credits. Emorva records the request and creates its own receipt.</p>}
         {(!directIssue||hasPayment)&&<label>Payment or receipt reference<input value={reference} onChange={event=>setReference(event.target.value)} required pattern="[A-Za-z0-9_\-]+" minLength={3} maxLength={65} autoComplete="off"/></label>}
         <label><span><input type="checkbox" checked={reviewed} onChange={event=>setReviewed(event.target.checked)}/> {directIssue&&!hasPayment?"I confirm the member and amount.":"I confirm the member, amount and payment received."}</span></label>
        </>}
       </div>
       {error&&<FailureNotice error={error}/>}
       <div className="app-sheet-actions">{reviewStep===0?<button type="button" className="app-completion-primary" disabled={locked} onClick={()=>setReviewStep(1)}>Continue to confirmation</button>:<>
        <button type="submit" disabled={locked||!reviewed}>Confirm fulfilment</button>
        <button type="button" disabled={locked} onClick={()=>setReviewStep(0)}>Back to review</button></>}
       </div>
      </form>
     </ActionSheet>}
    </>}
   </section>
 );
 const sharePanel=data?.currentAgent&&<section id="agent-sharing" className="desk-panel compact-pane" tabIndex={-1} hidden={active!=="agent-sharing"}>
     <a className="app-back-link" href="#agent-workspace" onClick={e=>navigate(e,"agent-workspace")}>← Back to agent Home</a><h2>Share your onboarding link</h2>
     {active==="agent-sharing"&&<><AgentOnboardingShare status={data.onboarding} onRefresh={refresh}/><AgentTelegramAssistant state={data.agentTelegramAssistant}/><AgentRoster/></> }
     <nav className="task-menu" aria-label="Agent settings"><a href="#agent-settings" onClick={e=>navigate(e,"agent-settings")}>Settings</a></nav>
   </section>;
 const contactPanel=data?.currentAgent&&<section id="agent-contacts" className="desk-panel compact-pane" tabIndex={-1} hidden={active!=="agent-contacts"}>
     <a className="app-back-link" href="#agent-sharing" onClick={e=>navigate(e,"agent-sharing")}>← Back to Share</a><h2>Agent contact details</h2>
     <form aria-label="Agent contact details" onSubmit={event=>{event.preventDefault();void submit({action:"set_agent_contacts",...contacts},"Contact details saved.");}}>
      <h3>How members reach you</h3>
      <p>Only members assigned to you can see these links when requesting credits. Leave a field blank to remove it.</p>
      <AgentContactFields value={contacts} onChange={setContacts} disabled={locked}/>
      <button className="desk-primary" disabled={locked}>Save contact details</button>
     </form>
   </section>;
 if(data?.directConnections)return <main className="connection-desk credits-workspace flagship-workspace compact-workspace agent-direct-workspace">
  <Ambient/><NetworkNotice/><ReconnectNotice/>
  <header className="credits-masthead"><a href="/app" aria-label="Emorva home"><img alt="" src="/assets/emorva-mark.png" width="32" height="32"/>Emorva</a><a className="app-back-link" href="/app">Member account</a></header>
  <div className="desk-hero credits-intro"><h1>{approvedAgent?"Agent dashboard":"My agent"}</h1>{approvedAgent&&data.application?.name&&<p>{data.application.name}</p>}</div>
  
  {approvedAgent?<><CompactDock menu={<DashboardMenu agent founder={founderAccess}/>} name="Agent dashboard" items={[{id:"agent-sharing",label:"My links",icon:"share"},{id:"agent-members",label:"Members",icon:"people"},{id:"agent-payout",label:"Payout",icon:"wallet"}]} active={["agent-members","agent-payout","agent-settings","agent-contacts"].includes(active)?active==="agent-contacts"?"agent-settings":active:"agent-sharing"} navigate={navigate}/>
   {!["agent-members","agent-settings","agent-payout","agent-contacts"].includes(active)&&<section id="agent-sharing" className="desk-panel task-fields" tabIndex={-1}><h2>My invitation links</h2><AgentOnboardingShare compact status={data.onboarding} onRefresh={refresh}/><details><summary>Telegram assistant</summary><AgentTelegramAssistant state={data.agentTelegramAssistant}/></details></section>}
   {active==="agent-members"&&<section id="agent-members" className="desk-panel" tabIndex={-1}><h2>Members</h2><ReviewInbox/><AgentRoster/></section>}
   {active==="agent-settings"&&<section id="agent-settings" className="desk-panel" tabIndex={-1}><h2>Settings</h2><nav className="task-menu" aria-label="Settings"><a href="#agent-payout" onClick={e=>navigate(e,"agent-payout")}>Payout</a>{data.currentAgent&&<a href="#agent-contacts" onClick={e=>navigate(e,"agent-contacts")}>Contact details</a>}<a href="/app?view=profile&section=account">Account and sign out</a></nav></section>}
   {active==="agent-payout"&&<section id="agent-payout" className="desk-panel" tabIndex={-1}><h2>My payout account</h2><AgentPayoutSetup/></section>}
   {active==="agent-contacts"&&data.currentAgent&&<section id="agent-contacts" className="desk-panel task-fields" tabIndex={-1}><a className="app-back-link" href="#agent-settings" onClick={e=>navigate(e,"agent-settings")}>Back to Settings</a><h2>Contact details</h2><form aria-label="Agent contact details" onSubmit={event=>{event.preventDefault();void submit({action:"set_agent_contacts",...contacts},"Contact details saved.");}}><AgentContactFields value={contacts} onChange={setContacts} disabled={locked}/><button className="desk-primary" disabled={locked}>Save contact details</button></form></section>}
  </>:<section className="desk-panel task-fields"><AccessDock signedIn/><p>Connections are paid directly after mutual agreement.</p>
   {data.selected?<p>{data.selected.active?"Your assigned agent is "+data.selected.name+".":"Your assigned agent is unavailable."}</p>:data.agents.length>0?<form onSubmit={event=>{event.preventDefault();void submit({action:"select",agentId:agent},"Agent selected.");}}>
    <label>Choose your agent<select value={agent} onChange={event=>setAgent(event.target.value)} required><option value="">Select an agent</option>{data.agents.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label><button className="desk-primary" disabled={locked}>Select agent</button>
   </form>:<Notice kind="empty" title="No agents are available."/>}
   {!data.application&&<a className="member-secondary" href="/agents/apply">Apply to become an agent</a>}{data.application&&<a className="member-secondary" href="/agents/apply">View application status</a>}
  </section>}
  {notice&&<p role="status">{notice.title}</p>}{error&&<FailureNotice error={error} onRetry={()=>void refresh()}/>}
 </main>;
 return <main className="connection-desk credits-workspace flagship-workspace compact-workspace">
  <Ambient/><NetworkNotice/><ReconnectNotice/>
  <header className="credits-masthead"><a href={founderOrigin?originReturn.href:showAgentFirst?"#agent-workspace":"/app"} aria-label="Emorva home"><img alt="" src="/assets/emorva-mark.png" width="32" height="32"/>Emorva</a><a className="app-back-link" href={originReturn.href}>{originReturn.label}</a><AppHelp homeHref={founderOrigin?originReturn.href:showAgentFirst?"/app/credits#agent-workspace":"/app"}/></header>
  {!data&&<div className="desk-hero credits-intro compact-wallet-heading"><h1>{location.hash==="#agent-payout"?"My payout account":"Wallet"}</h1></div>}
  {data&&<CompactDock name="Wallet sections" items={dockPages} active={dockActive} navigate={navigate}/>}
  {!data&&<AccessDock/>}
  {!busy&&!selected&&notice&&notice.scope===active&&<CompletionDialog title={notice.title} detail={notice.title==="Top-up requested."?"Your request is awaiting your agent. No credits have been added yet.":undefined} onDismiss={()=>setNotice(null)}/>}
  {error&&<FailureNotice error={error} retryLabel="Refresh workspace" onRetry={()=>void refresh()} disabled={locked}/>}
  {busy&&<PendingMoment title="Submitting…"/>}
  {!data&&error instanceof ExperienceError&&error.status===401&&<a className="desk-primary credits-signin" href={onboarding?referralSignin(onboarding):emailSigninHref(location.pathname+location.search+location.hash)}>{onboarding?"Continue to Emorva":"Sign in to member space"}</a>}
  {loading&&(data?<Notice kind="loading" title="Refreshing wallet…"/>:<BootState title={location.hash==="#agent-payout"?"Loading payout details…":"Loading wallet…"}/>)}
  {data&&<>
   {showAgentFirst&&agentWorkspace}
   <section className="desk-panel compact-pane" id="your-wallet" tabIndex={-1} hidden={active!=="your-wallet"}><h2>{isFounder?"Admin wallet":data.currentAgent?"Personal spending balance":"Your wallet"}</h2><p className="credits-balance"><strong>{unlimited?"Unlimited":data.balance.toLocaleString()}</strong><span>{unlimited?"Admin personal credits":"credits available"}</span></p>
    {isFounder&&<><p>{unlimited?"Your searches and connections are included.":"Credits you issue and your personal wallet are separate. Unlimited personal usage is not active yet."}</p>{unlimited&&data.balance>0&&<p>Purchased balance: {credits(data.balance)} (kept intact).</p>}
     <nav className="task-menu" aria-label="Admin funding"><a href="#agent-workspace" onClick={e=>navigate(e,"agent-workspace")}>Fund members</a><a href="/founder#founder-stock">Fund agents</a><a href="/founder#founder-funding">Funding overview</a><a href="/app?view=home">My member account</a></nav></>}
    {!isFounder&&<>
    {data.selected?<p>{data.selected.active?"Your agent is "+data.selected.name+".":"Your assigned agent is unavailable."}</p>:<>
     {data.agents.length>0?<form onSubmit={event=>{event.preventDefault();void submit({action:"select",agentId:agent},"Agent selected.");}}>
      <label>Verified agent<select value={agent} onChange={event=>setAgent(event.target.value)} required><option value="">Choose an agent</option>{data.agents.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <button className="desk-primary" disabled={locked}>Select agent</button>
     </form>:<Notice kind="empty" title="No agents are available."/>}

    </>}
    </>}
    <nav className="task-menu" aria-label="Wallet tasks">{(!isFounder||open)&&<a href="#wallet-topup" onClick={e=>navigate(e,"wallet-topup")}>{open?"View current top-up":"Request top-up"}</a>}<a href="#wallet-history" onClick={e=>navigate(e,"wallet-history")}>Top-up history</a></nav>
   </section>
   <section className="desk-panel compact-pane" id="wallet-topup" tabIndex={-1} hidden={active!=="wallet-topup"}><a className="app-back-link" href="#your-wallet" onClick={e=>navigate(e,"your-wallet")}>← Back to Wallet</a><h2>{open?"Current top-up":unlimited?"Admin entitlement":"Request a top-up"}</h2>
    {unlimited&&<Notice kind="info" title="No personal top-up is needed." detail="Your searches and connections are included. Existing requests can still be cancelled or reviewed."/>}
    {checkout&&unlimited&&<a className="desk-primary" href={checkoutConnectionReturn(checkout.connectionId)}>Return to connection</a>}
    {checkout&&!unlimited&&<p>After your top-up arrives, <a href={checkoutConnectionReturn(checkout.connectionId)}>return to this connection</a> to review the latest fee and balance.</p>}
    {data.canTopUp&&data.selected?.active&&!open?<form onSubmit={event=>void topUp(event)}>
      <label>Credit units<input type="number" min={1} max={1000000} step={1} required value={units} onChange={event=>setUnits(event.target.value)}/></label>
      <button className="desk-primary" disabled={locked}>Request top-up</button>
     </form>:!data.canTopUp&&!unlimited&&<Notice kind="locked" title="Top-up requests are unavailable."/>}
    {data.canTopUp&&data.selected?.active&&<div className="agent-contact-options">
     {data.selected.contacts?.whatsapp||data.selected.contacts?.telegram?<><p>Contact {data.selected.name} about credits.</p><div className="desk-actions">
      {data.selected.contacts?.whatsapp&&<a className="desk-primary" href={data.selected.contacts.whatsapp} target="_blank" rel="noopener noreferrer">Message on WhatsApp</a>}
      {data.selected.contacts?.telegram&&<a className="desk-primary" href={data.selected.contacts.telegram} target="_blank" rel="noopener noreferrer">Message on Telegram</a>}
     </div></>:<p>Your agent hasn’t added contact links yet. You can still send a top-up request here.</p>}
    </div>}
    {open&&<article className="desk-entry"><TopUpSummary item={open}/><button type="button" disabled={locked} onClick={()=>void submit({action:"cancel",requestId:open.id},"Top-up cancelled.")}>Cancel request</button></article>}
    {!data.selected?.active&&data.canTopUp&&<Notice kind="locked" title="Choose an available agent first." detail="Return to Wallet to see your agent options."/>}
   </section>
   <section className="desk-panel compact-pane" id="wallet-history" tabIndex={-1} hidden={active!=="wallet-history"}><a className="app-back-link" href="#your-wallet" onClick={e=>navigate(e,"your-wallet")}>← Back to Wallet</a><h2>Top-up history</h2>
    <label>Search your top-ups<input type="search" value={walletSearch} maxLength={100} placeholder="Request code or receipt" onChange={e=>{setSearchArea("wallet");setWalletSearch(e.target.value);setWalletPage(0);}}/></label>
    {memberTerm&&<p role="status">{searchError||(!results?"Searching…":results.requests.length?results.requests.length+" matching requests":"No matching requests.")}</p>}
    {!displayedRequests.length&&!memberTerm&&<Notice kind="empty" title="No top-ups yet."/>}
    {displayedRequests.slice(clippedWalletPage*previewSize,(clippedWalletPage+1)*previewSize).map(item=><article className="desk-entry" key={item.id}><TopUpSummary item={item}/>
     {item.state==="requested"&&<button type="button" disabled={locked} onClick={()=>void submit({action:"cancel",requestId:item.id},"Top-up cancelled.")}>Cancel request</button>}
    </article>)}
    <Pager index={clippedWalletPage} last={lastIndex(displayedRequests.length)} update={setWalletPage} name="Your top-up pages"/>
   </section>
   <section className="desk-panel compact-pane" id="credit-receipts" tabIndex={-1} hidden={active!=="credit-receipts"}><h2>Connection receipts</h2>
    <div className="desk-actions"><button type="button" disabled={!online||chargeLoading} onClick={()=>void loadCharges()}>{charges?"Refresh receipts":"Load receipts"}</button></div>
    {chargeLoading&&<p role="status">Loading receipts…</p>}
    {chargeError&&<p role="alert">{chargeError}</p>}
    {charges?.length===0&&<p role="status">No connection charges yet.</p>}
    {charges?.slice(clippedReceiptPage*previewSize,(clippedReceiptPage+1)*previewSize).map(({state,receipt})=><article className="desk-entry" key={receipt.id}>
     <div><strong>{credits(receipt.units)}</strong><small>{receipt.founderSponsored?(state==="credits_restored"?"Emorva-sponsored charge reversed":state==="charged"?"Emorva-sponsored":"Needs review"):state==="charged"?"Charged":state==="credits_restored"?"Credits restored":"Needs review"}</small>
      <small>Receipt <code style={{overflowWrap:"anywhere"}}>{receipt.id}</code></small></div>
    </article>)}
    <Pager index={clippedReceiptPage} last={lastIndex(charges?.length??0)} update={setReceiptPage} name="Receipt pages"/>
   </section>
   {!showAgentFirst&&agentWorkspace}
   {sharePanel}
   {data.currentAgent&&<section id="agent-settings" className="desk-panel compact-pane" hidden={active!=="agent-settings"}><h2>Settings</h2><nav className="task-menu"><a href="#agent-payout" onClick={e=>navigate(e,"agent-payout")}>Payout</a><a href="#agent-contacts" onClick={e=>navigate(e,"agent-contacts")}>Contact details</a></nav></section>}
   {data.currentAgent&&<section id="agent-payout" className="desk-panel compact-pane" hidden={active!=="agent-payout"}><a href="#agent-settings" onClick={e=>navigate(e,"agent-settings")}>Back to Settings</a><h2>Payout</h2>{active==="agent-payout"&&<AgentPayoutSetup/>}</section>}
   {contactPanel}
  </>}
 </main>;
}
