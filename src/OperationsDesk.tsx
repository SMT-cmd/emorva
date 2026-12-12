import AccessDock from "./AccessDock";
import {emailSigninHref} from "../shared/app-navigation";
import {BootState,Ambient,AppHelp,ReconnectNotice} from "./AppChrome";
import {SupportQueue} from "./MemberSupport";
import FinancePanel from "./FinancePanel";
import {useEffect,useState} from "react";
import {ExperienceError,FailureNotice,NetworkNotice,Notice,readAccountJson,useOnline} from "./ExperienceState";
import MediaModerationPanel from "./MediaModerationPanel";
import SafetyReportsPanel from "./SafetyReportsPanel";
import "./connection-desk.css";
import {CompactDock,useWorkspacePage,type WorkspaceLink} from "./CompactWorkspace";
import "./compact-workspace.css";

type Access={memberId:string;roles:string[];eligible:boolean};
export default function OperationsDesk(){
 const online=useOnline();
 const [failure,setFailure]=useState<unknown>(null);
 const [result,setResult]=useState<Access|null>(null),[state,setState]=useState<"loading"|"closed"|"signin"|"ready"|"error">("loading"),[version,setVersion]=useState(0);
 useEffect(()=>{
  let current=true;setState("loading");
  void readAccountJson<Access>("/api/operations-access").then(access=>{if(current){setResult(access);setState("ready");}})
   .catch(error=>{if(current){setFailure(error);setState(error instanceof ExperienceError&&error.status===404?"closed":error instanceof ExperienceError&&error.status===401?"signin":"error");}});
  return ()=>{current=false;};
 },[version]);
 const roles=state==="ready"?(result?.roles??[]):[];
 const queues:WorkspaceLink[]=[
  ...(roles.includes("trust_safety")?[
   {id:"trust-safety-queue",label:"Reports",icon:"shield" as const},
   {id:"media-queue",label:"Media",icon:"image" as const},
   {id:"support-queue",label:"Help desk",icon:"help" as const}
  ]:[]),
  ...(roles.includes("finance")?[{id:"finance-queue",label:"Finance",icon:"wallet" as const}]:[]),
 ];
 const items:WorkspaceLink[]=queues.length?[{id:"staff-home",label:"Home",icon:"home"},...queues]:[];
 const dockItems=items.length>4?items.filter(item=>item.id!=="support-queue"):items;
 const {active,navigate}=useWorkspacePage(items,"staff-home");
 const [opened,setOpened]=useState<string[]>([]);
 useEffect(()=>{if(active)setOpened(old=>old.includes(active)?old:[...old,active]);},[active]);
 const pane=(item:WorkspaceLink)=>{
  if(item.id==="staff-home")return <section className="desk-panel"><h2>Your assigned work</h2><nav className="founder-home-actions" aria-label="Staff tasks">{queues.map(queue=><a key={queue.id} href={"#"+queue.id} onClick={event=>navigate(event,queue.id)}>{queue.label}</a>)}</nav></section>;
  if(item.id==="trust-safety-queue")return <><h2>Trust &amp; Safety</h2><SafetyReportsPanel/></>;
  if(item.id==="media-queue")return <MediaModerationPanel/>;
  if(item.id==="support-queue")return <SupportQueue/>;
  return <FinancePanel visible={active===item.id}/>;
 };
 return <main className="connection-desk flagship-workspace flagship-operations compact-workspace"><Ambient/><NetworkNotice/><ReconnectNotice/><header className="flagship-brand"><a href={items.length?"#staff-home":"/app"} aria-label="Emorva home"><img src="/assets/emorva-mark.png" alt="" width="32" height="32"/>Emorva</a><AppHelp homeHref={items.length?"/operations#staff-home":"/app"}/></header><div className="desk-hero"><h1>{roles.length===1&&roles.includes("finance")?"Finance workspace":roles.length===1&&roles.includes("trust_safety")?"Trust & Safety workspace":"Emorva staff"}</h1><p>Choose an assigned queue.</p></div>
 {state==="loading"&&<BootState title="Checking staff access…"/>}
 {state==="closed"&&<Notice kind="locked" title="Staff operations are not open."/>}
 {state==="signin"&&<><Notice kind="locked" title="Sign in on the website to continue."/><a className="member-secondary" href={emailSigninHref("/operations"+location.hash)}>Go to sign-in</a></>}
 {state==="error"&&<FailureNotice error={failure} onRetry={()=>setVersion(n=>n+1)} disabled={!online}/>}
 {state==="ready"&&result&&<>
  {!items.length&&<Notice kind="forbidden" title="No staff role assigned" detail={result.eligible?"Share your account reference with your founder if you should have staff access.":"This account isn’t eligible for a staff role yet."}/>}
  {!items.length&&result.eligible&&<section className="desk-panel"><h2>Your account reference</h2><p><code>{result.memberId}</code></p></section>}
  {!!items.length&&<CompactDock name="Staff queues" items={dockItems} active={active} navigate={navigate}/>}
  {items.length>0&&active!=="staff-home"&&<a className="app-back-link" href="#staff-home" onClick={e=>navigate(e,"staff-home")}>← Back to Home</a>}
  {items.map(item=><section key={item.id} id={item.id} className="compact-pane" tabIndex={-1} aria-label={item.label+" queue"} hidden={active!==item.id}>
   {(active===item.id||opened.includes(item.id))&&pane(item)}
  </section>)}
 </>}
 {!items.length&&<AccessDock/>}
 </main>;
}
