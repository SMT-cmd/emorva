import {progress} from "./Journeys";
import {supportUrl} from "../shared/support-contact";
import {crownReferralAlias,namedCrownReferral} from "../shared/onboarding-link-status";
import {AgentPublicJoin} from "./AgentPublicReferral";
import {validPublicAgentSlug} from "../shared/agent-public-slug.js";
import {CompletionDialog,PendingMoment} from "./CompletionDialog";
import {emailSigninDestination} from "../shared/app-navigation";
import {TaskProgress} from "./TaskJourney";
import {emailJourney} from "../shared/task-journey";
import {BootState,Ambient,ReconnectNotice} from "./AppChrome";
import type {FeedbackKind} from "../shared/experience-feedback";
import AccessDock from "./AccessDock";
import {telegramOnboardingLink,telegramSigninLink} from "./TelegramWebSignin";
import {agentOnboardingToken} from "./ReferralLink";
import {ExperienceError,NetworkNotice,Notice,readAccountJson,useOnline} from "./ExperienceState";
import {useEffect,useLayoutEffect,useRef,useState} from "react";
import type {FormEvent} from "react";
import "./members.css";
import "./email-signin.css";

type Mode="login"|"signup"|"confirm"|"recover"|"reset";
const views:Record<Mode,{title:string;detail:string;action:string;busy:string}>={
 login:{title:"Enter your password",detail:"Use your Emorva account password to continue.",action:"Sign in with email",busy:"Signing in…"},
 signup:{title:"Create your account",detail:"Enter your email and a password. We’ll send a six-digit code.",action:"Create an account",busy:"Requesting your code…"},
 confirm:{title:"Confirm your email",detail:"Enter the six-digit code in your Emorva confirmation email.",action:"Confirm email",busy:"Confirming your email…"},
 recover:{title:"Reset your password",detail:"Enter your account email to request a password reset code.",action:"Send reset code",busy:"Requesting your code…"},
 reset:{title:"Choose a new password",detail:"Use a strong password that you haven’t used elsewhere.",action:"Update password",busy:"Updating your password…"},
};
const signupStart={title:"Create your account",detail:"Enter the email address you want to use for Emorva.",action:"Continue",busy:"Continuing…"};
const resetStart={title:"Enter your reset code",detail:"Use the six-digit code sent to your email.",action:"Continue",busy:"Continuing…"};
const loginStart={title:"Sign in with email",detail:"Start with the email address you use for Emorva.",action:"Continue",busy:"Continuing…"};
export async function emailAction(action:Mode|"logout",form?:{updates?:boolean;journey?:string;email:string;password:string;code:string;onboardingCode?:string;namedRecruiterSlug?:string;invite?:string;recruitmentConsent?:boolean;publicAgentSlug?:string;publicAgentConsent?:boolean}){
 return readAccountJson<{signedIn?:boolean;checkEmail?:boolean;passwordUpdated?:boolean}>("/api/email-signin",{
  method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action,...form})
 },action==="reset"?35000:action==="logout"?9000:20000);
}
export default function EmailSignin(){
 const query=new URLSearchParams(location.search),next=query.get("next"),requestedMode=query.get("mode");
 const founder=next==="founder",agent=next==="agent";
 const agentSlugs=query.getAll("agent"),publicAgentSlug=!founder&&!agent&&agentSlugs.length===1&&validPublicAgentSlug(agentSlugs[0])?agentSlugs[0]:"";
 const onboardingCode=founder||agent||publicAgentSlug?"":agentOnboardingToken(location.search);
 const invite=!founder&&!agent&&!publicAgentSlug&&!onboardingCode&&/^[a-f0-9]{32}$/.test(query.get("invite")||"")?query.get("invite")!:undefined;
 const [telegramEnabled,setTelegramEnabled]=useState(false);
 const [publicAgentConsent,setPublicAgentConsent]=useState(false);
 const [provenanceEnabled,setProvenanceEnabled]=useState(false),[recruitmentConsent,setRecruitmentConsent]=useState(false);
 const [enabled,setEnabled]=useState<boolean|null>(null),[probe,setProbe]=useState(0),[unavailable,setUnavailable]=useState(false);
 const [mode,setMode]=useState<Mode>("login"),[email,setEmail]=useState(""),[password,setPassword]=useState(""),[code,setCode]=useState("");
 const [updates,optIn]=useState(false);
 const [part,setPart]=useState<0|1>(0);
 const submitLock=useRef(false);
 const [message,setMessage]=useState<{kind:FeedbackKind;text:string}|null>(null),[busy,setBusy]=useState(false),[visible,setVisible]=useState(false);
 const [justConfirmed,setJustConfirmed]=useState(false),[founderSession,setFounderSession]=useState<boolean|null>(null);
 const [signedIn,setSignedIn]=useState(false),[signupEnabled,setSignupEnabled]=useState(false);
 const codeInput=useRef<HTMLInputElement>(null),focusCode=useRef(false);
 const heading=useRef<HTMLHeadingElement>(null),moveFocus=useRef(false),initialView=useRef(true);
 const emailFirst=mode==="login"&&part===0, passwordStep=mode==="login"&&part===1;
 const signupFirst=false, resetFirst=mode==="reset"&&part===0;
 const localStep=emailFirst||signupFirst||resetFirst;
 const signInStep=mode==="signup"||mode==="confirm"?{current:mode==="signup"?1:2,total:2}:emailJourney(mode,part);
 const stageKey=mode+"-"+part;
 const telegramLink=onboardingCode?telegramOnboardingLink(onboardingCode):telegramSigninLink;
 const destination=!agent&&!founder&&query.getAll("return").length===1&&query.get("return")==="/crown"?"/crown":emailSigninDestination(new URLSearchParams(location.search).get("return"),founder?"/founder":agent?"/agents/apply":"/app"),view=emailFirst?loginStart:signupFirst?signupStart:resetFirst?resetStart:views[mode];
 const backDestination=(()=>{const url=new URL(destination,location.origin);if(onboardingCode&&url.pathname==="/app")url.searchParams.set("join",onboardingCode);if(onboardingCode&&url.pathname==="/crown"){const alias=crownReferralAlias(location.search);if(alias)url.searchParams.set("via",alias);const named=namedCrownReferral(location.search);if(named)url.searchParams.set("agentInvite",named);}return url.pathname+url.search+url.hash;})();
 const online=useOnline();
 useEffect(()=>{let keep=true;setUnavailable(false);setEnabled(null);void readAccountJson<{enabled?:boolean;signedIn?:boolean;telegramSignedIn?:boolean;signupEnabled?:boolean;agentSignupProvenance?:boolean}>("/api/email-signin")
  .then(v=>{if(keep){
   setEnabled(v.enabled===true);setSignedIn(v.signedIn===true||v.telegramSignedIn===true);setSignupEnabled(v.signupEnabled===true);setProvenanceEnabled(v.agentSignupProvenance===true);
   if(initialView.current&&v.signupEnabled===true&&(requestedMode==="signup"||(requestedMode!=="login"&&(onboardingCode||publicAgentSlug))))setMode("signup");
   initialView.current=false;
  }})
  .catch(()=>{if(keep){setEnabled(false);setUnavailable(true);}});return ()=>{keep=false;};},[probe,onboardingCode,publicAgentSlug,requestedMode]);
 useEffect(()=>{
  if(!founder||!signedIn){setFounderSession(null);return;}
  let live=true;setFounderSession(null);
  void readAccountJson<{signedIn?:boolean}>("/api/founder-signin",{cache:"no-store"}).then(v=>{if(live)setFounderSession(v.signedIn===true);}).catch(()=>{});
  return()=>{live=false;};
 },[founder,signedIn]);
 useEffect(()=>{
  if(agent)return;
  let keep=true;
  void readAccountJson<{enabled?:boolean}>("/api/telegram-web-signin").then(v=>{if(keep)setTelegramEnabled(v.enabled===true);}).catch(()=>{});
  return ()=>{keep=false;};
 },[onboardingCode,agent]);
 useLayoutEffect(()=>{
  if(focusCode.current&&codeInput.current){focusCode.current=false;moveFocus.current=false;codeInput.current.focus();codeInput.current.select();return;}
  if(moveFocus.current){moveFocus.current=false;heading.current?.focus();}
 },[stageKey,message]);
 const switchTo=(next:Mode)=>{
  moveFocus.current=true;setMode(next);setPart(0);setMessage(null);setCode("");setPassword("");setVisible(false);setRecruitmentConsent(false);setPublicAgentConsent(false);
 };
 const hasPassword=passwordStep||mode==="signup"||mode==="reset"&&part===1,hasCode=resetFirst||mode==="confirm";
 const backPart=()=>{moveFocus.current=true;setPart(0);setMessage(null);setPassword("");setVisible(false);};
 const submit=(event:FormEvent)=>{
  event.preventDefault();if(submitLock.current||busy)return;
  if(localStep){moveFocus.current=true;setMessage(null);setPart(1);return;}
  if(!online)return;
  submitLock.current=true;setBusy(true);setMessage(null);
  void emailAction(mode,{email,password,code,invite,updates,journey:!agent&&!founder&&(destination.startsWith("/crown")||mode==="confirm")?destination:undefined,onboardingCode:onboardingCode||undefined,namedRecruiterSlug:onboardingCode?namedCrownReferral(location.search)??undefined:undefined,recruitmentConsent:mode==="confirm"&&!!onboardingCode&&provenanceEnabled&&recruitmentConsent,publicAgentSlug:publicAgentSlug||undefined,publicAgentConsent:mode==="confirm"&&publicAgentConsent}).then(async r=>{
   if(r.signedIn===true){if(mode==="confirm"&&!founder&&!agent&&!publicAgentSlug){location.replace(destination==="/app"?"/app?view=profile":destination==="/crown"?"/crown#join-crown":destination);return;}if(mode==="confirm"){setJustConfirmed(true);setSignedIn(true);setPassword("");setCode("");setMessage(null);return;}if(publicAgentSlug){setSignedIn(true);return;}
    if(mode==="login"&&destination==="/app"&&!onboardingCode&&!invite){
     try{const access=await readAccountJson<{signedIn?:boolean;provider?:string}>("/api/founder-signin",{cache:"no-store"},5000);if(access.signedIn===true&&access.provider==="supabase"){location.replace("/founder");return;}}catch{/* Normal member sign-in still succeeds if Founder status cannot be checked. */}
    }
    if(destination==="/app"&&!agent&&!founder&&!onboardingCode&&!invite){try{const p=await progress();if(p.destination?.startsWith("/crown")){location.replace(p.destination);return;}}catch{}}
    location.replace(destination);return;}
   if(r.checkEmail===true&&(mode==="signup"||mode==="recover")){
    switchTo(mode==="signup"?"confirm":"reset");
    setMessage({kind:"info",text:"If your email is eligible, a code is on its way. Check spam if you don’t see it."});
    return;
   }
   if(r.passwordUpdated===true&&mode==="reset"){
    switchTo("login");setMessage({kind:"success",text:"Password updated. Sign in with your new password."});return;
   }
   throw new Error("Emorva couldn’t confirm the result. Try again.");
  }).catch((error:unknown)=>{
   if((mode==="reset"||mode==="confirm")&&error instanceof ExperienceError&&error.status===401){
    focusCode.current=true;
    if(mode==="reset"){setPart(0);setPassword("");}
    setMessage({kind:"expired",text:mode==="reset"?"This reset code is invalid or expired. Check the latest email or request a new code.":"This confirmation code is invalid or expired. Check the latest email or return to account setup."});
    return;
   }
   if(mode==="login"&&error instanceof ExperienceError&&error.status>=500&&error.kind!=="offline"){
    setMessage({kind:"server",text:"Email sign-in is temporarily unavailable. Wait a moment and try again."});return;
   }
   setMessage({kind:error instanceof ExperienceError&&error.status!==401?error.kind:"error",text:error instanceof Error?error.message:"Couldn’t complete that request. Try again."});
  }).finally(()=>{submitLock.current=false;setBusy(false);});
 };
 return <main className="member-app email-access app-access-screen"><Ambient/><div className="email-access-shell app-access-stage">
 <a className="email-brand app-entry-brand" href="/app" aria-label="Emorva home"><img src="/assets/emorva-mark.png" alt="" width="38" height="38"/>Emorva</a>
 <a className="app-back-link email-back-link" href={backDestination}><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 12H5m7-7-7 7 7 7"/></svg><span>Back to app</span></a><NetworkNotice/><ReconnectNotice/>
 <section className="member-panel email-card experience-enter" aria-label="Email access">
 {enabled!==null&&<header className="email-header">
 <div key={stageKey} className="email-stage">
 {enabled===true&&!signedIn&&<TaskProgress {...signInStep} label={mode==="login"?"Email sign-in":mode==="signup"||mode==="confirm"?"Create your account":"Reset your password"}/>}
 <p className="email-eyebrow">{founder?"Founder access":agent?"Agent application":destination.startsWith("/crown")?destination.includes("entry=")||destination.includes("leaderboard")?"Crown · Vote":"Crown · Contestant":"Your Emorva account"}</p>
 <h1 id="email-title" ref={heading} tabIndex={-1}>{signedIn?justConfirmed?"Account confirmed":"You’re signed in":view.title}</h1>
 {enabled===true&&!signedIn&&<p>{view.detail}</p>}
 {invite&&!signedIn&&signupEnabled&&<p>You’re joining by invitation. Your friend sees totals only, never your matches or contact details.</p>}
 {publicAgentSlug&&!signedIn&&<p>Invitation from @{publicAgentSlug}. Your existing agent assignment will never be changed automatically.</p>}
 {onboardingCode&&!signedIn&&signupEnabled&&<p>New accounts created through this link are linked to the agent who shared it.</p>}
 </div>
 </header>}
 {enabled===null?<BootState title="Checking email access…"/>:unavailable?<Notice kind="error" title="Couldn’t check email access." detail="Try again, or open Emorva in Telegram." onRetry={()=>setProbe(n=>n+1)} disabled={!online}/>:signedIn?
 <>{founder&&founderSession===false?<><Notice kind="info" title="This account does not have Founder access." detail="Use your approved Founder email."/><button type="button" className="member-primary" disabled={busy} onClick={async()=>{setBusy(true);try{await emailAction("logout");location.reload();}catch(e){setMessage({kind:"error",text:e instanceof Error?e.message:"Couldn’t sign out."});setBusy(false);}}}>Use another account</button>{message&&<Notice kind={message.kind} title={message.text}/>}</>:<>{publicAgentSlug&&<AgentPublicJoin slug={publicAgentSlug}/>} {!busy&&justConfirmed&&<CompletionDialog title="Your email is confirmed." detail="Your account is ready." primary={{label:founder?"Continue to founder workspace":agent?"Continue to agent application":destination==="/crown"?"Continue to Crown":"Continue to your account",href:destination}} onDismiss={()=>setJustConfirmed(false)}/>}{!justConfirmed&&<a className="member-primary email-primary" href={destination}>{founder?"Continue to founder workspace":agent?"Continue to agent application":destination==="/crown"?"Continue to Crown":"Continue to your account"}</a>}</>}</>:!enabled?<Notice kind="locked" title="Email sign-in isn’t open yet."/>:<>
 {!busy&&message?.kind==="success"?<CompletionDialog title="Password updated. Sign in with your new password." onDismiss={()=>setMessage(null)}/>:message&&<Notice kind={message.kind} title={message.text} alert={message.kind!=="info"}/>}
 {busy&&<PendingMoment title={view.busy}/>}
 <form key={stageKey} className="member-form email-form email-fields" onSubmit={submit} aria-busy={busy}>
 {hasPassword&&mode!=="signup"?<div className="email-identity">
 <div><small>{mode==="login"?"Signing in as":"Email address"}</small><span>{email}</span></div>
 <input type="hidden" autoComplete="username" name="username" value={email}/>
 <button className="email-link email-edit" type="button" disabled={busy} onClick={backPart}>{mode==="reset"?"Change code":"Change email"}</button>
 </div>:<label>Email address<input required type="email" value={email} autoComplete={emailFirst?"username":"email"} maxLength={254} autoCapitalize="none" spellCheck={false} onChange={e=>{setEmail(e.target.value);setRecruitmentConsent(false);setPublicAgentConsent(false);}} readOnly={busy}/></label>}
 {hasCode&&<label>Six-digit code<input ref={codeInput} required value={code} onChange={e=>setCode(e.target.value.replace(/[^0-9]/g,"").slice(0,6))} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} readOnly={busy}/></label>}
 {hasPassword&&<div className="email-password">
 <label htmlFor="email-password">{mode==="login"?"Password":"New password"}</label>
 <div className="email-password-field"><input id="email-password" required type={visible?"text":"password"} minLength={mode==="login"?1:12} maxLength={72} value={password} autoComplete={mode==="login"?"current-password":"new-password"} onChange={e=>setPassword(e.target.value)} readOnly={busy} aria-describedby={mode==="login"?undefined:"email-password-hint"}/>
 <button type="button" className="email-reveal" aria-controls="email-password" aria-label={visible?"Hide password":"Show password"} onClick={()=>setVisible(!visible)}>{visible?"Hide":"Show"}</button></div>
 {mode!=="login"&&<small id="email-password-hint">Use at least 12 characters.</small>}
 </div>}
 {mode==="confirm"&&publicAgentSlug&&<label className="email-referral-consent"><input type="checkbox" checked={publicAgentConsent} onChange={e=>setPublicAgentConsent(e.target.checked)} disabled={busy}/> I agree to link my new account to @{publicAgentSlug} and record the first-signup attribution privately, including a signup total for that agent without my name or gender. This does not authorize Crown rewards. You can leave this unchecked and join without an agent.</label>}
 {mode==="confirm"&&onboardingCode&&provenanceEnabled&&<label className="email-referral-consent">
 <input type="checkbox" checked={recruitmentConsent} onChange={e=>setRecruitmentConsent(e.target.checked)} disabled={busy}/>
 Optional: save which approved agent link you used to first join Emorva for private referral measurement, including a signup total for that agent without your name or gender. This is not a reward and doesn’t affect signup. Crown reporting requires a separate choice you can stop later.
 </label>}
 {(mode==="signup"||passwordStep)&&!founder&&!agent&&<label className="email-referral-consent"><input type="checkbox" checked={updates} onChange={e=>optIn(e.target.checked)}/>Email me application updates and one reminder if I leave setup unfinished. Optional. Turn off in Notifications.</label>}
 {passwordStep&&<button className="email-link email-forgot" type="button" disabled={busy} onClick={()=>switchTo("recover")}>Forgot password?</button>}
 <button type="submit" className="member-primary email-primary" disabled={busy||(!localStep&&!online)}>{busy?view.busy:view.action}</button>
 </form>
 <div className="email-actions">
 {emailFirst?<>
 {signupEnabled&&<p>New to Emorva? <button type="button" className="email-link" disabled={busy} onClick={()=>switchTo("signup")}>Create an account</button></p>}
 <button type="button" className="email-link" disabled={busy} onClick={()=>switchTo("confirm")}>I have a confirmation code</button>
 </>:!passwordStep&&<>
 {mode==="signup"&&<button type="button" className="email-link" disabled={busy} onClick={()=>switchTo("confirm")}>I have a confirmation code</button>}
 {mode==="recover"&&<button type="button" className="email-link" disabled={busy} onClick={()=>switchTo("reset")}>I have a reset code</button>}
 {mode==="reset"&&<button type="button" className="email-link" disabled={busy} onClick={()=>switchTo("recover")}>Request a new code</button>}
 {mode==="confirm"&&signupEnabled&&<button type="button" className="email-link" disabled={busy} onClick={()=>switchTo("signup")}>Back to account setup</button>}
 <button type="button" className="email-link" disabled={busy} onClick={()=>switchTo("login")}>Back to sign in</button>
 </>}
 </div>
 </>}
 <div className="email-alt">{!signedIn&&(unavailable||(message&&!["success","info"].includes(message.kind)))&&<p><a className="email-link" href={supportUrl} target="_blank" rel="noopener noreferrer">Need help? Contact Emorva Support</a></p>}{!signedIn&&!agent&&!publicAgentSlug&&telegramEnabled&&telegramLink&&(!enabled||unavailable?<a className="email-telegram" href={telegramLink}>Sign in</a>:mode==="login"&&<details><summary>Need help signing in?</summary><a className="email-link" href={telegramSigninLink}>Access an existing Telegram account</a>{destination==="/crown"&&<p>After signing in, return to Crown using the app.</p>}</details>)}</div>
 </section></div><AccessDock/></main>;
}
