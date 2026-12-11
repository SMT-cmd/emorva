import AccessDock from "./AccessDock";
import {telegramOnboardingLink,telegramSigninLink} from "./TelegramWebSignin";
import {agentOnboardingToken} from "./ReferralLink";
import {ExperienceError,NetworkNotice,Notice,readAccountJson,useOnline} from "./ExperienceState";
import {useEffect,useRef,useState} from "react";
import type {FormEvent} from "react";
import "./members.css";
import "./email-signin.css";

type Mode="login"|"signup"|"confirm"|"recover"|"reset";
const steps:Partial<Record<Mode,{name:string;current:number}>>={
 signup:{name:"Create your account",current:1},confirm:{name:"Create your account",current:2},
 recover:{name:"Reset your password",current:1},reset:{name:"Reset your password",current:2},
};
const views:Record<Mode,{title:string;detail:string;action:string;busy:string}>={
 login:{title:"Enter your password",detail:"Use your Emorva account password to continue.",action:"Sign in with email",busy:"Signing in…"},
 signup:{title:"Create your account",detail:"Enter your email address and choose a password. We’ll send you a confirmation code.",action:"Create an account",busy:"Requesting your code…"},
 confirm:{title:"Confirm your email",detail:"Enter the six-digit code in your Emorva confirmation email.",action:"Confirm email",busy:"Confirming your email…"},
 recover:{title:"Reset your password",detail:"Enter your account email to request a password reset code.",action:"Send reset code",busy:"Requesting your code…"},
 reset:{title:"Choose a new password",detail:"Enter the six-digit reset code from your email and choose a new password.",action:"Update password",busy:"Updating your password…"},
};
const loginStart={title:"Sign in with email",detail:"Start with the email address you use for Emorva.",action:"Continue",busy:"Continuing…"};
export async function emailAction(action:Mode|"logout",form?:{email:string;password:string;code:string;onboardingCode?:string}){
 return readAccountJson<{signedIn?:boolean;checkEmail?:boolean;passwordUpdated?:boolean}>("/api/email-signin",{
  method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action,...form})
 },action==="reset"?35000:action==="logout"?9000:20000);
}
export default function EmailSignin(){
 const next=new URLSearchParams(location.search).get("next");
 const founder=next==="founder",agent=next==="agent";
 const onboardingCode=founder||agent?"":agentOnboardingToken(location.search);
 const [telegramEnabled,setTelegramEnabled]=useState(false);
 const [enabled,setEnabled]=useState<boolean|null>(null),[probe,setProbe]=useState(0),[unavailable,setUnavailable]=useState(false);
 const [mode,setMode]=useState<Mode>("login"),[email,setEmail]=useState(""),[password,setPassword]=useState(""),[code,setCode]=useState("");
 const [loginStarted,setLoginStarted]=useState(false);
 const [message,setMessage]=useState<{kind:"error"|"success"|"info";text:string}|null>(null),[busy,setBusy]=useState(false),[visible,setVisible]=useState(false);
 const [signedIn,setSignedIn]=useState(false),[signupEnabled,setSignupEnabled]=useState(false);
 const codeInput=useRef<HTMLInputElement>(null);
 const heading=useRef<HTMLHeadingElement>(null),moveFocus=useRef(false),initialView=useRef(true);
 const emailFirst=mode==="login"&&!loginStarted, passwordStep=mode==="login"&&loginStarted;
 const signInStep=mode==="login"?{name:"Email sign-in",current:loginStarted?2:1}:steps[mode];
 const stageKey=mode==="login"?(loginStarted?"login-password":"login-email"):mode;
 const telegramLink=onboardingCode?telegramOnboardingLink(onboardingCode):telegramSigninLink;
 const destination=founder?"/founder":agent?"/agents/apply":"/app",view=emailFirst?loginStart:views[mode];
 const online=useOnline();
 useEffect(()=>{let keep=true;setUnavailable(false);setEnabled(null);void readAccountJson<{enabled?:boolean;signedIn?:boolean;telegramSignedIn?:boolean;signupEnabled?:boolean}>("/api/email-signin")
  .then(v=>{if(keep){
   setEnabled(v.enabled===true);setSignedIn(v.signedIn===true||v.telegramSignedIn===true);setSignupEnabled(v.signupEnabled===true);
   if(initialView.current&&onboardingCode&&v.signupEnabled===true)setMode("signup");
   initialView.current=false;
  }})
  .catch(()=>{if(keep){setEnabled(false);setUnavailable(true);}});return ()=>{keep=false;};},[probe,onboardingCode]);
 useEffect(()=>{
  if(agent)return;
  let keep=true;
  void readAccountJson<{enabled?:boolean}>("/api/telegram-web-signin").then(v=>{if(keep)setTelegramEnabled(v.enabled===true);}).catch(()=>{});
  return ()=>{keep=false;};
 },[onboardingCode,agent]);
 useEffect(()=>{if(moveFocus.current){moveFocus.current=false;heading.current?.focus();}},[stageKey]);
 const switchTo=(next:Mode)=>{
  moveFocus.current=true;setMode(next);setLoginStarted(false);setMessage(null);setCode("");setPassword("");setVisible(false);
 };
 const hasPassword=passwordStep||mode==="signup"||mode==="reset",hasCode=mode==="reset"||mode==="confirm";
 const submit=(event:FormEvent)=>{
  event.preventDefault();if(busy||!online)return;
  if(emailFirst){moveFocus.current=true;setMessage(null);setLoginStarted(true);return;}
  setBusy(true);setMessage(null);
  void emailAction(mode,{email,password,code,onboardingCode:onboardingCode||undefined}).then(r=>{
   if(r.signedIn){location.replace(destination);return;}
   if(r.checkEmail&&(mode==="signup"||mode==="recover")){
    switchTo(mode==="signup"?"confirm":"reset");
    setMessage({kind:"info",text:"If your email is eligible, a code is on its way. Check spam if you don’t see it."});
    return;
   }
   if(r.passwordUpdated&&mode==="reset"){
    switchTo("login");setMessage({kind:"success",text:"Password updated. Sign in with your new password."});return;
   }
   throw new Error("Emorva couldn’t confirm the result. Try again.");
  }).catch((error:unknown)=>{
   if(hasCode&&error instanceof ExperienceError&&error.status===401){
    setMessage({kind:"error",text:mode==="reset"?"This reset code is invalid or expired. Check the latest email or request a new code.":"This confirmation code is invalid or expired. Check the latest email or return to account setup."});
    codeInput.current?.focus();codeInput.current?.select();
    return;
   }
   setMessage({kind:"error",text:error instanceof Error?error.message:"Couldn’t complete that request. Try again."});
  }).finally(()=>setBusy(false));
 };
 return <main className="member-app email-access app-access-screen"><div className="email-access-shell app-access-stage">
 <a className="email-brand app-entry-brand" href="/" aria-label="Emorva home"><img src="/assets/emorva-mark.png" alt="" width="38" height="38"/>Emorva</a>
 <NetworkNotice/>
 <section className="member-panel email-card experience-enter" aria-labelledby="email-title">
 <header className="email-header">
 <div key={stageKey} className="email-stage">
 {enabled===true&&!signedIn&&signInStep&&<div className="email-step" role="group" aria-label={signInStep.name}>
 <span>Step {signInStep.current} of 2</span><span className="email-step-track" aria-hidden="true"><i/><i className={signInStep.current===2?"filled":""}/></span>
 </div>}
 <p className="email-eyebrow">{founder?"Founder access":agent?"Agent application":"Your Emorva account"}</p>
 <h1 id="email-title" ref={heading} tabIndex={-1}>{signedIn?"You’re signed in":view.title}</h1>
 {enabled===true&&!signedIn&&<p>{view.detail}</p>}
 {onboardingCode&&!signedIn&&signupEnabled&&<p>New accounts created through this link are linked to the agent who shared it.</p>}
 </div>
 </header>
 {enabled===null?<Notice kind="loading" title="Checking email access…"/>:unavailable?<Notice kind="error" title="Couldn’t check email access." detail="Try again, or open Emorva in Telegram." onRetry={()=>setProbe(n=>n+1)} disabled={!online}/>:signedIn?
 <a className="member-primary email-primary" href={destination}>{founder?"Continue to founder workspace":agent?"Continue to agent application":"Continue to your account"}</a>:!enabled?<Notice kind="locked" title="Email sign-in isn’t open yet."/>:<>
 {message&&<div className={"email-feedback email-feedback-"+message.kind} role={message.kind==="error"?"alert":"status"}>{message.text}</div>}
 <form key={stageKey} className="member-form email-form email-fields" onSubmit={submit} aria-busy={busy}>
 {passwordStep?<div className="email-identity">
 <div><small>Signing in as</small><span>{email}</span></div>
 <input type="hidden" autoComplete="username" name="username" value={email}/>
 <button className="email-link email-edit" type="button" disabled={busy} onClick={()=>switchTo("login")}>Back</button>
 </div>:<label>Email address<input required type="email" value={email} autoComplete={emailFirst?"username":"email"} maxLength={254} autoCapitalize="none" spellCheck={false} onChange={e=>setEmail(e.target.value)} readOnly={busy}/></label>}
 {hasCode&&<label>Six-digit code<input ref={codeInput} required value={code} onChange={e=>setCode(e.target.value.replace(/[^0-9]/g,"").slice(0,6))} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} readOnly={busy}/></label>}
 {hasPassword&&<div className="email-password">
 <label htmlFor="email-password">{mode==="login"?"Password":"New password"}</label>
 <div className="email-password-field"><input id="email-password" required type={visible?"text":"password"} minLength={mode==="login"?1:12} maxLength={72} value={password} autoComplete={mode==="login"?"current-password":"new-password"} onChange={e=>setPassword(e.target.value)} readOnly={busy} aria-describedby={mode==="login"?undefined:"email-password-hint"}/>
 <button type="button" className="email-reveal" aria-controls="email-password" aria-label={visible?"Hide password":"Show password"} onClick={()=>setVisible(!visible)}>{visible?"Hide":"Show"}</button></div>
 {mode!=="login"&&<small id="email-password-hint">Use at least 12 characters.</small>}
 </div>}
 {passwordStep&&<button className="email-link email-forgot" type="button" disabled={busy} onClick={()=>switchTo("recover")}>Forgot password?</button>}
 <button type="submit" className="member-primary email-primary" disabled={busy||!online}>{busy?view.busy:view.action}</button>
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
 <footer className="email-alt">{!signedIn&&!agent&&telegramEnabled&&telegramLink&&<a className="email-telegram" href={telegramLink}>Continue with Telegram</a>}</footer>
 </section></div><AccessDock/></main>;
}
