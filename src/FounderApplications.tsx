import {CompletionDialog,PendingMoment} from "./CompletionDialog";
import {useEffect,useRef,useState} from "react";
import {applicationReviewHash,applicationPageSize,confirmedApplicationDecision} from "../shared/founder-review";
import {FailureNotice,Notice,readAccountJson,useOnline} from "./ExperienceState";
import {AgentOnboardingShare} from "./ReferralLink";
import type {OnboardingStatus} from "../shared/onboarding-link-status";
import {Pager} from "./CompactWorkspace";
export type ApplicationRecord={id:string;name:string;state:"pending"|"approved"|"declined";onboarding?:OnboardingStatus|null};
type Queue={applications:ApplicationRecord[];pendingCount:number;page:number};
const endpoint="/api/founder-workspace";
export function FounderApplications({onRefresh}:{onRefresh:()=>Promise<void>}){
 const online=useOnline();
 const [page,setPage]=useState(0),[probe,setProbe]=useState(0),[queue,setQueue]=useState<Queue|null>(null),[error,setError]=useState<unknown>(null),[loading,setLoading]=useState(true);
 useEffect(()=>{const controller=new AbortController();setLoading(true);setError(null);
  void readAccountJson<Queue>(endpoint+"?pendingPage="+page,{signal:controller.signal,cache:"no-store"}).then(result=>{if(!controller.signal.aborted){if(!Array.isArray(result.applications)||!Number.isSafeInteger(result.pendingCount)||!Number.isSafeInteger(result.page))throw new Error("The application queue could not be confirmed.");setQueue(result);}}).catch(e=>{if(!controller.signal.aborted)setError(e);}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});return ()=>controller.abort();},[page,probe]);
 const refresh=()=>{setProbe(n=>n+1);void onRefresh().catch(()=>{});};
 return <section id="founder-applications" className="desk-panel founder-task" tabIndex={-1} aria-labelledby="pending-title">
  <a className="app-back-link" href="#founder-today">← Back to Home</a><h2 id="pending-title">Pending applications</h2><a className="founder-light-action" href="#founder-agents">View approved and declined agents</a>
  {loading?<Notice kind="loading" title="Loading applications…"/>:error!=null?<FailureNotice error={error} onRetry={refresh} disabled={!online}/>:queue&&<>
   <p role="status">{queue.pendingCount.toLocaleString("en-NG")} awaiting your decision</p>
   {!queue.applications.length?<Notice kind="empty" title="No applications waiting" detail="Decided applications move to Manage agents."/>:<div className="founder-records">{queue.applications.map(application=><article key={application.id} className="desk-entry founder-record"><div><strong>{application.name}</strong><small>Awaiting review</small></div><a className="founder-light-action" href={applicationReviewHash(application.id)}>Review application</a></article>)}</div>}
   <Pager index={queue.page} last={Math.max(0,Math.ceil(queue.pendingCount/applicationPageSize)-1)} update={setPage} name="Application pages"/>
   <button type="button" className="founder-light-action" disabled={!online} onClick={refresh}>Refresh applications</button>
  </>}
 </section>;
}
export function FounderApplicationReview({id,onRefresh}:{id:string;onRefresh:()=>Promise<void>}){
 const online=useOnline();
 const [application,setApplication]=useState<ApplicationRecord|null>(null),[loading,setLoading]=useState(true),[probe,setProbe]=useState(0);
 const [failure,setFailure]=useState<unknown>(null),[decision,setDecision]=useState<"approve"|"decline"|null>(null),[busy,setBusy]=useState(false),[confirmed,setConfirmed]=useState<"approve"|"decline"|null>(null),[refreshWarning,setRefreshWarning]=useState(false);
 const [celebrate,setCelebrate]=useState(false);
 const lock=useRef(false),heading=useRef<HTMLHeadingElement>(null),confirmation=useRef<HTMLHeadingElement>(null);
 useEffect(()=>{const controller=new AbortController();setLoading(true);setFailure(null);setApplication(current=>current?.state==="approved"||current?.state==="declined"?current:null);setDecision(null);
  void readAccountJson<{application:ApplicationRecord}>(endpoint+"?application="+encodeURIComponent(id),{cache:"no-store",signal:controller.signal}).then(result=>{if(!controller.signal.aborted){if(result.application?.id!==id||!['pending','approved','declined'].includes(result.application.state))throw new Error("The application could not be confirmed.");setApplication(result.application);}}).catch(e=>{if(!controller.signal.aborted)setFailure(e);}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});return ()=>controller.abort();},[id,probe]);
 useEffect(()=>{heading.current?.focus({preventScroll:true});},[id]);
 useEffect(()=>{if(decision)confirmation.current?.focus();},[decision]);
 const checkAgain=()=>{setDecision(null);setProbe(n=>n+1);};
 async function confirm(){
  if(!decision||application?.state!=="pending"||!online||lock.current||failure!=null)return;
  lock.current=true;setBusy(true);setFailure(null);
  try{const result=await readAccountJson<unknown>(endpoint,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:decision,memberId:id})});
   if(!confirmedApplicationDecision(result))throw new Error("Emorva could not confirm this decision. Check the application before trying again.");
   setConfirmed(decision);setCelebrate(true);setApplication({...application,state:decision==="approve"?"approved":"declined"});setDecision(null);
   // Re-read the saved decision and eligibility; approval alone is not a usable link.
   if(decision==="approve")checkAgain();
   try{await onRefresh();}catch{setRefreshWarning(true);}
  }catch(error){
   setDecision(null);
   // A lost response is not a failed decision. Read once, never repeat a write.
   try{
    const {application:saved}=await readAccountJson<{application:ApplicationRecord}>(endpoint+"?application="+encodeURIComponent(id),{cache:"no-store"});
    if(saved?.id!==id||!["approved","declined"].includes(saved.state))throw error;
    setApplication(saved);
    if(saved.state===(decision==="approve"?"approved":"declined")){setConfirmed(decision);setCelebrate(true);}
    try{await onRefresh();}catch{setRefreshWarning(true);}
   }catch{setFailure(error);}
  }
  finally{lock.current=false;setBusy(false);}
 }
 return <section id="founder-application" className="desk-panel founder-task" tabIndex={-1} aria-labelledby="application-title">
  <a className="app-back-link" href="#founder-applications">← Back to applications</a><h2 id="application-title" ref={heading} tabIndex={-1}>Review application</h2>
  {loading&&<Notice kind="loading" title="Opening application…"/>}
  {failure!=null&&(confirmed?<><Notice kind="info" title="Decision saved" detail="Agent details could not refresh."/><button type="button" className="founder-light-action" disabled={busy||!online} onClick={checkAgain}>Refresh details</button></>:<FailureNotice error={failure} retryLabel="Check application status" onRetry={checkAgain} disabled={busy||!online}/>)}
  {!busy&&confirmed&&celebrate&&<CompletionDialog title={confirmed==="approve"?"Application approved":"Application declined"} detail={confirmed==="approve"?`${application?.name??"The agent"} is now listed in Manage agents.`:"The application is marked as declined."} onDismiss={()=>setCelebrate(false)}/>}
  {!loading&&application&&<>
   <dl className="application-summary"><div><dt>Agent display name</dt><dd>{application.name}</dd></div><div><dt>Application status</dt><dd>{application.state==="pending"?"Awaiting review":application.state==="approved"?"Approved":"Declined"}</dd></div></dl>
   {confirmed?<><p>Decision recorded.</p>{refreshWarning&&<Notice kind="info" title="The decision was saved." detail="The overview could not refresh. Open the applications list to check the latest status."/>}<a className="app-back-link" href="#founder-applications">Back to pending applications</a></>:application.state!=="pending"?<Notice kind="info" title="A decision has already been recorded." detail="Return to applications to review another."/>:decision?<div className="application-confirm" aria-busy={busy}>
    <h3 tabIndex={-1} ref={confirmation}>{decision==="approve"?"Approve":"Decline"} {application.name}?</h3><p>{decision==="approve"?"This approves their agent application. The existing verification requirements still apply, and no credits are allocated.":"This records a declined application. The decision cannot be changed from this screen."}</p>
    {busy&&<PendingMoment title="Recording your decision…"/>}<div className="application-actions"><button className="desk-primary" type="button" disabled={busy||!online||failure!=null} onClick={()=>void confirm()}>{decision==="approve"?"Confirm approval":"Confirm decline"}</button><button type="button" className="founder-light-action" disabled={busy} onClick={()=>{setDecision(null);heading.current?.focus();}}>Cancel</button></div>
   </div>:<div className="application-actions"><button type="button" className="desk-primary" disabled={busy||!online||failure!=null} onClick={()=>setDecision("approve")}>Approve</button><button type="button" className="founder-light-action" disabled={busy||!online||failure!=null} onClick={()=>setDecision("decline")}>Decline</button></div>}
   {application.state==="approved"&&<><h3>Member onboarding</h3><AgentOnboardingShare status={application.onboarding} founderMemberId={id} onRefresh={checkAgain}/><a className="app-back-link" href="#founder-agents">Manage agents</a></>}
  </>}
 </section>;
}
