import {validPublicAgentSlug} from "../shared/agent-public-slug.js";
import {CompletionDialog,PendingMoment} from "./CompletionDialog";
import {confirmedCreditAction} from "../shared/credit-action-confirmation";
import {TaskHeading,TaskProgress} from "./TaskJourney";
import {useEffect,useRef,useState,type FormEvent} from "react";
import {BootState,Ambient,AppHelp,ReconnectNotice} from "./AppChrome";
import {ExperienceError,FailureNotice,NetworkNotice,Notice,readAccountJson,useOnline} from "./ExperienceState";
import AccessDock from "./AccessDock";
import {emailSigninHref} from "../shared/app-navigation";
import type {OnboardingStatus} from "../shared/onboarding-link-status";
import AgentContactFields from "./AgentContactFields";
import "./connection-desk.css";
import "./credits-workspace.css";
import "./agent-application.css";

type Application={
 onboarding?:OnboardingStatus|null;
 namedAgentLinks?:boolean;
 application:{name:string;state:"pending"|"approved"|"declined"}|null;
 currentAgent:{referralCode:string;stock:number}|null;
};
const path="/api/credits";
export default function AgentApplication(){
 const [data,setData]=useState<Application|null>(null),[state,setState]=useState<"loading"|"signin"|"locked"|"error"|"ready">("loading"),[probe,setProbe]=useState(0);
 const [name,setName]=useState(""),[busy,setBusy]=useState(false),[feedback,setFeedback]=useState<unknown>(null),[submitted,setSubmitted]=useState(false);
 const [contacts,setContacts]=useState({whatsapp:"",telegram:""});
 const [step,setStep]=useState(0),[uncertain,setUncertain]=useState(false);
 const writing=useRef(false);
 const online=useOnline();
 useEffect(()=>{
  let alive=true;
  setState("loading");
  void readAccountJson<Application>(path,{cache:"no-store"}).then(value=>{if(alive){setData(value);setState("ready");setUncertain(false);setFeedback(null);}})
   .catch(error=>{if(alive)setState(error instanceof ExperienceError&&error.status===401?"signin":error instanceof ExperienceError&&(error.status===404||error.status===403)?"locked":"error");});
  return ()=>{alive=false;};
 },[probe]);
 async function apply(e:FormEvent){
  e.preventDefault();
  if(writing.current||busy||state!=="ready"||data?.application||uncertain)return;
  if(step<2){if(step===0){const value=name.trim();if(data?.namedAgentLinks&&!validPublicAgentSlug(value.toLowerCase().replaceAll(" ","-"))){setFeedback(new ExperienceError("Choose a unique name using 3–40 letters, numbers, spaces or hyphens, starting with a letter.",400));return;}if(value.length<2){setFeedback(new ExperienceError("Enter at least two characters for your matchmaking name.",400));return;}}setFeedback(null);setStep(step+1);return;}
  if(!online)return;
  writing.current=true;setBusy(true);setFeedback(null);setSubmitted(false);
  try{
   const response=await readAccountJson<Application>(path,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:"apply",name,...contacts})});
   if(!confirmedCreditAction({action:"apply",name},{application:response.application}))throw new Error("Emorva could not confirm the application. Refresh its status before trying again.");
   setData(response);setSubmitted(true);
  }catch(error){
   if(error instanceof ExperienceError&&error.status===401){setState("signin");return;}
   setFeedback(error);
   if(error instanceof ExperienceError&&(error.status===400||error.status===409)&&/matchmaking name/i.test(error.message))setStep(0);
   if(!(error instanceof ExperienceError)||error.status>=500||error.status===408||error.status===429)setUncertain(true);
  }finally{writing.current=false;setBusy(false);}
 }
 return <main className="connection-desk credits-workspace agent-application flagship-workspace app-task-with-dock task-screen" id="agent-application"><Ambient/>
  <header className="credits-masthead"><a href="/" aria-label="Emorva home"><img alt="" src="/assets/emorva-mark.png" width="32" height="32"/>Emorva</a><a href="/app">Back to Home</a><AppHelp/></header>
  <NetworkNotice/><ReconnectNotice/>
  <div className="desk-hero credits-intro task-screen-title"><h1>Agent application</h1></div>
  <section className="desk-panel agent-apply-card" aria-label="Agent application">
   {state==="loading"?<BootState title="Checking your agent application…"/>:
    state==="signin"?<>
     <h2>Start with your Emorva account</h2><p>Sign in or create an Emorva account to apply. You’ll return here once you’re signed in.</p>
     <a className="desk-primary credits-signin" href={emailSigninHref("/agents/apply","agent")}>Sign in</a>
    </>:state==="locked"?<Notice kind="locked" title="Agent applications aren’t available right now." detail="No application was submitted."/>:
    state==="error"?<Notice kind="error" title="Couldn’t load your application." detail="No changes were made. Try again when you’re connected." onRetry={()=>setProbe(n=>n+1)} disabled={!online}/>:
    data?.currentAgent?<>
     <h2>Your agent account is ready</h2><p>Manage your agent profile and share your onboarding link with members.</p>
     <a className="desk-primary credits-signin" href="/app/credits?from=agent#agent-sharing">Open agent dashboard</a>
     <a className="founder-light-action" href="/app/credits?from=agent#agent-payout">Set up payouts</a>
    </>:data?.application?<>
     <h2>Application status</h2>
     {data.application.state==="pending"?<><Notice kind="info" title="Awaiting review" detail="Return here to check the decision." onRetry={()=>setProbe(n=>n+1)} retryLabel="Check application status" disabled={!online}/>{!busy&&submitted&&<CompletionDialog title="Application received" detail="The Emorva team will review your application." onDismiss={()=>setSubmitted(false)}/>}</>:
      data.application.state==="declined"?<Notice kind="locked" title="Application not approved" detail="You can still use your member account."/>:
      <><a className="desk-primary credits-signin" href="/app/credits?from=agent#agent-sharing">Open agent dashboard</a><a className="founder-light-action" href="/app/credits?from=agent#agent-payout">Set up payouts</a></>}
    </>:<form className="task-form" onSubmit={e=>void apply(e)} aria-busy={busy}>
     <TaskProgress current={step+1} total={3} label="Agent application progress"/>
     <TaskHeading stage={step} id="agent-application-question">{["What should members call you?","How can members reach you?","Review your application"][step]}</TaskHeading>
     <div className="task-fields" key={step}>
      {step===0&&<><p>Applying is free. Approved agents get a dashboard with both member and Crown invitation links. Personal matchmaking age verification is separate.</p><label>Matchmaking name<input required value={name} onChange={e=>setName(e.target.value)} minLength={2} maxLength={60} autoComplete="organization" readOnly={busy}/></label><p>Use a unique name for your personalised invitation links.</p></>}
      {step===1&&<><p>Both contact methods are optional. We share these only with assigned members once your agent account is active.</p><AgentContactFields value={contacts} onChange={setContacts} disabled={busy}/></>}
      {step===2&&<><dl className="task-summary"><div><dt>Matchmaking name</dt><dd>{name}</dd></div><div><dt>WhatsApp</dt><dd>{contacts.whatsapp||"Not provided"}</dd></div><div><dt>Telegram</dt><dd>{contacts.telegram||"Not provided"}</dd></div></dl><p>Our team will review your application. Your agent account becomes active after approval.</p></>}
     </div>
     {feedback!=null&&<FailureNotice error={feedback}/>}
     {uncertain&&<Notice kind="info" title="Check your application status before submitting again." detail="Your draft is still here."/>}
     {busy&&<PendingMoment title="Submitting application…"/>}
     <div className="task-actions">
      {step>0&&!uncertain&&<button type="button" className="member-secondary" disabled={busy} onClick={()=>{setFeedback(null);setStep(step-1);}}>Back</button>}
      {uncertain?<button type="button" className="desk-primary" disabled={busy||!online} onClick={()=>setProbe(n=>n+1)}>Check application status</button>:<button className="desk-primary" type="submit" disabled={busy||step===2&&!online}>{step<2?"Continue":busy?"Submitting…":"Submit application"}</button>}
     </div>
    </form>}
  </section>
  <AccessDock signedIn={!!data} agent={data?.application?.state==="approved"}/>
 </main>;
}
