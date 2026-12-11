import {useEffect,useState,type FormEvent} from "react";
import {ExperienceError,NetworkNotice,Notice,readAccountJson,useOnline} from "./ExperienceState";
import {ReferralLink} from "./ReferralLink";
import AgentContactFields from "./AgentContactFields";
import "./connection-desk.css";
import "./credits-workspace.css";
import "./agent-application.css";

type Application={
 application:{name:string;state:"pending"|"approved"|"declined"}|null;
 currentAgent:{referralCode:string;stock:number}|null;
};
const path="/api/credits";
export default function AgentApplication(){
 const [data,setData]=useState<Application|null>(null),[state,setState]=useState<"loading"|"signin"|"locked"|"error"|"ready">("loading"),[probe,setProbe]=useState(0);
 const [name,setName]=useState(""),[busy,setBusy]=useState(false),[feedback,setFeedback]=useState("");
 const [contacts,setContacts]=useState({whatsapp:"",telegram:""});
 const online=useOnline();
 useEffect(()=>{
  let alive=true;
  setState("loading");
  void readAccountJson<Application>(path,{cache:"no-store"}).then(value=>{if(alive){setData(value);setState("ready");}})
   .catch(error=>{if(alive)setState(error instanceof ExperienceError&&error.status===401?"signin":error instanceof ExperienceError&&(error.status===404||error.status===403)?"locked":"error");});
  return ()=>{alive=false;};
 },[probe]);
 async function apply(e:FormEvent){
  e.preventDefault();
  if(busy||!online||state!=="ready"||data?.application)return;
  setBusy(true);setFeedback("");
  try{
   const response=await readAccountJson<Application>(path,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:"apply",name,...contacts})});
   setData(response);
  }catch(error){
   if(error instanceof ExperienceError&&error.status===401){setState("signin");return;}
   setFeedback(error instanceof Error?error.message:"Couldn’t submit the application. Try again.");
  }finally{setBusy(false);}
 }
 return <main className="connection-desk credits-workspace agent-application" id="agent-application">
  <header className="credits-masthead"><a href="/" aria-label="Emorva home"><img alt="" src="/assets/emorva-mark.png" width="32" height="32"/>Emorva</a><a href="/app">Member space</a></header>
  <NetworkNotice/>
  <div className="desk-hero credits-intro"><p>EMORVA AGENT PROGRAMME</p><h1>Become an Emorva agent</h1><p>Approved agents get their own workspace and member onboarding link. Applying doesn’t cost anything.</p></div>
  <section className="desk-panel agent-apply-card" aria-label="Agent application">
   {state==="loading"?<Notice kind="loading" title="Checking your agent application…"/>:
    state==="signin"?<>
     <h2>Start with your Emorva account</h2><p>Sign in with your email. If you’ve been invited to create an account, you can do that on the next screen and return here.</p>
     <a className="desk-primary credits-signin" href="/sign-in/email?next=agent">Continue with email</a>
    </>:state==="locked"?<Notice kind="locked" title="Agent applications aren’t available right now." detail="No application was submitted."/>:
    state==="error"?<Notice kind="error" title="Couldn’t load your application." detail="No changes were made. Try again when you’re connected." onRetry={()=>setProbe(n=>n+1)} disabled={!online}/>:
    data?.currentAgent?<>
     <h2>Your agent account is ready</h2><p>Manage your stock, review assigned requests and share your link with members.</p>
     <a className="desk-primary credits-signin" href="/app/credits#agent-workspace">Open agent workspace</a>
     <ReferralLink token={data.currentAgent.referralCode}/>
    </>:data?.application?<>
     <h2>Application status</h2>
     {data.application.state==="pending"?<Notice kind="empty" title="Application received" detail="The Emorva team will review it. Return to this page to check the decision."/>:
      data.application.state==="declined"?<Notice kind="locked" title="Application not approved" detail="You can still use your member account."/>:
      <Notice kind="locked" title="Agent workspace unavailable" detail="Your application is approved, but your agent account isn’t available right now."/>}
    </>:<form onSubmit={e=>void apply(e)} aria-busy={busy}>
     <h2>Agent application</h2>
     <label>Agent display name<input required value={name} onChange={e=>setName(e.target.value)} minLength={2} maxLength={60} autoComplete="organization" readOnly={busy}/></label>
     <p>This is the name members will see if your application is approved.</p>
     <AgentContactFields value={contacts} onChange={setContacts} disabled={busy}/>
     <p>These contacts are only shared with assigned members once your agent account is active.</p>
     {feedback&&<Notice kind="error" title={feedback}/>}
     <button className="desk-primary" type="submit" disabled={busy||!online}>{busy?"Submitting…":"Submit application"}</button>
    </form>}
  </section>
  <footer className="credits-footer"><span>Emorva · For adults 18+</span><nav aria-label="Agent help and legal"><a href="/safety">Safety</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a></nav></footer>
 </main>;
}
