import {AgentPublicClaim} from "./AgentPublicReferral";
import {useEffect,useState} from "react";
import "./referral-link.css";
import {confirmedRecruitmentHref,confirmedCrownOnboardingHref,confirmedOnboardingHref,officialOrigin,onboardingMessage,type OnboardingStatus} from "../shared/onboarding-link-status";
import {Notice,FailureNotice,readAccountJson,useOnline} from "./ExperienceState";

const tokenPattern=/^[A-Za-z0-9_-]{3,65}$/;
export function agentOnboardingToken(search:string){
 const query=new URLSearchParams(search),values=[...query.getAll("join"),...query.getAll("ref")];
 return values.length===1&&tokenPattern.test(values[0])?values[0]:"";
}
export function agentOnboardingSignin(token:string){
 return tokenPattern.test(token)?"/sign-in/email?join="+encodeURIComponent(token):"/sign-in/email";
}
// Preserve previously shared credit/onboarding links.
export const referralToken=agentOnboardingToken;
export const referralSignin=agentOnboardingSignin;
export const agentApplicationLink=officialOrigin+"/agents/apply";
const aliasPattern=/^(?:[0-9a-f]{8}|[0-9a-f]{10}|[0-9a-f]{12}|[0-9a-f]{16})$/;
export function ReferralLink({token}:{token:string}){
 const [loaded,setLoaded]=useState<{token:string;alias:string}|null>(null);
 const [attempt,retry]=useState(0);
 useEffect(()=>{
  if(!tokenPattern.test(token))return;
  const controller=new AbortController();
  void (async()=>{
   try{
    const response=await fetch("/api/agent-onboarding-link",{method:"POST",headers:{"content-type":"application/json"},
     body:JSON.stringify({code:token}),signal:controller.signal});
    const result=await response.json() as {alias?:unknown};
    if(!response.ok||typeof result.alias!=="string"||!aliasPattern.test(result.alias))throw new Error("Onboarding link unavailable");
    if(!controller.signal.aborted)setLoaded({token,alias:result.alias});
   }catch{
    if(!controller.signal.aborted)setLoaded({token,alias:""});
   }
  })();
  return ()=>controller.abort();
 },[token,attempt]);
 if(!tokenPattern.test(token))return null;
 if(loaded?.token!==token)return <p role="status">Loading member onboarding link…</p>;
 if(!loaded.alias)return <div className="referral-share"><p role="status">The member onboarding link could not be loaded.</p>
  <button type="button" className="referral-secondary" onClick={()=>{setLoaded(null);retry(value=>value+1);}}>Try again</button></div>;
 return <ShareLink key={loaded.alias} href={officialOrigin+"/a/"+loaded.alias} label="Member onboarding link"
  description="New members who sign up through this link are assigned to you automatically."/>;
}
/** Status returned only by the authenticated agent or founder workspace. */
export function AgentOnboardingShare({status,founderMemberId,onRefresh}:{status:OnboardingStatus|null|undefined;founderMemberId?:string;onRefresh:()=>void|Promise<void>}){
 const [busy,setBusy]=useState(false),[updated,setUpdated]=useState<OnboardingStatus|null>(null),[error,setError]=useState<unknown>(null);
 const online=useOnline();
 useEffect(()=>{setUpdated(null);setError(null);},[status,founderMemberId]);
 const current=updated??status;
 const href=confirmedOnboardingHref(current),crownHref=confirmedCrownOnboardingHref(current),recruitmentHref=confirmedRecruitmentHref(current);
 const message=onboardingMessage(current);
 async function prepare(){
  if(busy||!online||current?.state!=="missing-link")return;
  setBusy(true);setError(null);
  try{
   const result=await readAccountJson<{onboarding:OnboardingStatus}>(founderMemberId?"/api/founder-workspace":"/api/credits",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(founderMemberId?{action:"prepareOnboardingLink",memberId:founderMemberId}:{action:"prepareOnboardingLink"})});
   if(!result.onboarding||typeof result.onboarding.state!=="string")throw new Error("Link preparation could not be confirmed.");
   setUpdated(result.onboarding);
  }catch(e){setError(e);}finally{setBusy(false);}
 }
 if(recruitmentHref&&!href)return <><ShareLink href={recruitmentHref} label="Member invitation link" description="Recruit new members under your approved agent name. Matchmaking, payments and private member access require their own account checks."/><ShareLink href={recruitmentHref+"/crown"} label="Crown invitation link" description="Invite contestants directly to Crown with your referral preserved."/><button type="button" className="referral-secondary" onClick={()=>void onRefresh()}>Refresh link status</button></>;
 if(href)return <><ShareLink href={recruitmentHref||href} label="Member onboarding link" description="Members who register through this link are assigned automatically. They do not need to enter a referral code."/>{(recruitmentHref||crownHref)&&<ShareLink href={recruitmentHref?recruitmentHref+"/crown":crownHref!} label="Crown invitation link" description="Opens the Crown campaign before registration and keeps your agent referral linked to the signup flow."/>}{!founderMemberId&&<AgentPublicClaim/>}</>;
 return <div className="referral-share">
  <Notice kind={current?.state==="missing-link"?"info":"locked"} title={message.title} detail={message.detail}/>
  {error!=null&&<FailureNotice error={error} onRetry={()=>void onRefresh()} disabled={!online||busy}/>}
  {busy&&<Notice kind="saving" title="Preparing your link…"/>}
  {current?.state==="missing-link"&&<button type="button" className="desk-primary" disabled={busy||!online||error!=null} onClick={()=>void prepare()}>Prepare member link</button>}
  {current?.state==="verification-required"&&!founderMemberId&&<a className="desk-primary" href="/app?view=profile#age-verification">Open account verification</a>}
  <button type="button" className="referral-secondary" disabled={!online||busy} onClick={()=>{setUpdated(null);setError(null);void onRefresh();}}>Refresh link status</button>
 </div>;
}
export function ShareLink({href,label,description}:{href:string;label:string;description:string}){
 const [status,setStatus]=useState("");
 const [show,setShow]=useState(false);
 const name=label.toLowerCase();
 async function copy(){
  try{await navigator.clipboard.writeText(href);setStatus(label+" copied.");}
  catch{setShow(true);setStatus("Copy is unavailable here. Press and hold the link to copy it.");}
 }
 async function share(){
  try{await navigator.share({title:"Emorva · "+label,url:href});}
  catch(error){if(!(error instanceof DOMException)||error.name!=="AbortError")await copy();}
 }
 return <div className="referral-share">
  <div><strong>{label}</strong><p>{description}</p></div>
  <div className="referral-share-actions">
   <button type="button" className="desk-primary" onClick={()=>void copy()}>Copy {name}</button>
   {typeof navigator.share==="function"&&<button type="button" className="referral-secondary" onClick={()=>void share()}>Share {name}</button>}
   <button type="button" className="referral-secondary" onClick={()=>setShow(v=>!v)} aria-expanded={show}>{show?"Hide link":"Show link"}</button>
  </div>
  {show&&<a href={href} className="referral-url" rel="noreferrer">{href}</a>}
  <span role="status">{status}</span>
 </div>;
}
