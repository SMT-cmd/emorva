import {SupportQueue} from "./MemberSupport";
import FinancePanel from "./FinancePanel";
import {useEffect,useState} from "react";
import {ExperienceError,NetworkNotice,Notice,readAccountJson,useOnline} from "./ExperienceState";
import MediaModerationPanel from "./MediaModerationPanel";
import SafetyReportsPanel from "./SafetyReportsPanel";
import "./connection-desk.css";

type Access={memberId:string;roles:string[];eligible:boolean};
export default function OperationsDesk(){
 const online=useOnline();
 const [result,setResult]=useState<Access|null>(null),[state,setState]=useState<"loading"|"closed"|"signin"|"ready"|"error">("loading"),[version,setVersion]=useState(0);
 useEffect(()=>{
  let current=true;setState("loading");
  void readAccountJson<Access>("/api/operations-access").then(access=>{if(current){setResult(access);setState("ready");}})
   .catch(error=>{if(current)setState(error instanceof ExperienceError&&error.status===404?"closed":error instanceof ExperienceError&&error.status===401?"signin":"error");});
  return ()=>{current=false;};
 },[version]);
 return <main className="connection-desk"><NetworkNotice/><header className="desk-hero"><h1>Emorva staff</h1><p>Tools appear only for the role assigned to you.</p></header>
 {state==="loading"&&<Notice kind="loading" title="Checking staff access…"/>}
 {state==="closed"&&<Notice kind="locked" title="Staff operations are not open."/>}
 {state==="signin"&&<><Notice kind="locked" title="Sign in on the website to continue."/><a className="member-secondary" href="/app">Go to sign-in</a></>}
 {state==="error"&&<Notice kind="error" title="Couldn’t check your staff access." onRetry={()=>setVersion(n=>n+1)} disabled={!online}/>}
 {state==="ready"&&result&&<>
  {!result.roles.length&&<Notice kind="locked" title="No staff role assigned" detail={result.eligible?"Share your account reference with your founder if you should have staff access.":"This account isn’t eligible for a staff role yet."}/>}
  {!result.roles.length&&result.eligible&&<section className="desk-panel"><h2>Your account reference</h2><p><code>{result.memberId}</code></p></section>}
  {result.roles.includes("trust_safety")&&<><h2>Trust &amp; Safety</h2><MediaModerationPanel/><SafetyReportsPanel/><SupportQueue/></>}
  {result.roles.includes("finance")&&<FinancePanel/>}
 </>}
 </main>;
}
