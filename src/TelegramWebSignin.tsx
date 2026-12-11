import {safeAppDestination} from "../shared/app-navigation";
import {Ambient,ReconnectNotice} from "./AppChrome";
import type {FeedbackKind} from "../shared/experience-feedback";
import AccessDock from "./AccessDock";
import {agentOnboardingToken} from "./ReferralLink";
import {useEffect,useRef,useState,type FormEvent} from "react";
import {ExperienceError,NetworkNotice,Notice,readAccountJson,useOnline} from "./ExperienceState";
import "./email-signin.css";

export const telegramSigninLink="https://t.me/EmorvaBot?start=signin";
export const telegramOnboardingLink=(code:string)=>/^[A-Za-z0-9_-]{3,59}$/.test(code)
 ? "https://t.me/EmorvaBot?start=join_"+encodeURIComponent(code):null;

export async function telegramWeb(action:string,init="",proof?:{code:string;pin:string}|{onboardingCode:string}){
 return readAccountJson<{code?:string;pin?:string;signedIn?:boolean;workspace?:"member"|"founder"}>("/api/telegram-web-signin",{
  method:"POST",headers:{"content-type":"application/json",...(init?{authorization:"tma "+init}:{})},body:JSON.stringify({action,...proof})
 });
}
export function TelegramWebFinish(){
 const [onboardingCode]=useState(()=>agentOnboardingToken(location.search));
 const [returnTo]=useState(()=>safeAppDestination(new URLSearchParams(location.search).get("return")));
 const [handoffCode,setHandoffCode]=useState(()=>window.location.hash.slice(1));
 const [pin,setPin]=useState(""),[note,setNote]=useState(""),[busy,setBusy]=useState(false),[accountLink,setAccountLink]=useState(false),[codeRejected,setCodeRejected]=useState(false);
 const [noteKind,setNoteKind]=useState<FeedbackKind>("error");
 const pinInput=useRef<HTMLInputElement>(null);
 const online=useOnline();
 useEffect(()=>{
  if(window.location.hash)history.replaceState(null,"",window.location.pathname);
 },[]);
 const available=/^[0-9a-f]{64}$/.test(handoffCode);
 async function finish(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(busy||!online)return;
  setBusy(true);
  setNote("");setNoteKind("error");setCodeRejected(false);setAccountLink(false);
  try{
   const result=await telegramWeb("redeem","",{code:handoffCode,pin:pin.trim().toLowerCase()});
   if(result.signedIn!==true)throw new ExperienceError("Emorva couldn’t confirm sign-in. Check your account before retrying.",503);
   const {workspace}=result;
   setHandoffCode("");
   window.location.replace(workspace==="founder"?(returnTo?.startsWith("/founder")?returnTo:"/founder"):(returnTo&&!returnTo.startsWith("/founder")?returnTo:"/app"));
  }catch(error){
   if(error instanceof ExperienceError&&error.status===401){
    setCodeRejected(true);setNoteKind("expired");
    setNote("This code or link couldn’t be verified. Check the code in your Mini App, or open a fresh link from Telegram.");
    pinInput.current?.focus();pinInput.current?.select();
   }else {setNoteKind(error instanceof ExperienceError?error.kind:"error");setNote(error instanceof Error?error.message:"Sign-in could not finish.");}
   setAccountLink(error instanceof ExperienceError&&error.status===409);
   if(error instanceof ExperienceError&&(error.status===503||error.kind==="timeout")){
    try{
     const current=await readAccountJson<{signedIn:boolean}>("/api/telegram-web-signin",{cache:"no-store"});
     if(current.signedIn)setAccountLink(true);
    }catch{/* The original status stays available while connectivity recovers. */}
   }
  }finally{setBusy(false);}
 }
 return <main className="member-app email-access app-access-screen"><Ambient/><div className="email-access-shell app-access-stage">
 <a className="email-brand app-entry-brand" href="/app" aria-label="Emorva home"><img src="/assets/emorva-mark.png" alt="" width="38" height="38"/>Emorva</a>
 <a href="/app" className="app-back-link">← Back to app</a><NetworkNotice/><ReconnectNotice/>
 <section className="member-panel email-card experience-enter" aria-labelledby="telegram-email-title">
 <header className="email-header"><p className="email-eyebrow">Telegram access</p><h1 id="telegram-email-title">Emorva sign-in</h1>
 {available&&<p>Use the code currently shown in your own Emorva Mini App.</p>}
 </header>
 {note&&<Notice kind={noteKind} title={note}/>}
 {busy&&<Notice kind="saving" title="Confirming your sign-in…"/>}
 {available?<form className="member-form email-form" aria-busy={busy} onSubmit={event=>void finish(event)}>
 <label>Code shown in your Mini App <input ref={pinInput} value={pin} onChange={e=>setPin(e.target.value)} required pattern="[0-9A-Fa-f]{8}" maxLength={8} autoComplete="off" autoCapitalize="none" spellCheck={false} readOnly={busy}/></label>
 <button type="submit" className="member-primary email-primary" disabled={busy||!online}>{busy?"Signing in…":"Sign in"}</button></form>:
 <Notice kind="expired" title="Open a fresh sign-in link from the Emorva Mini App."/>}
 {accountLink&&<p><a href="/app?view=profile">Go to your account</a></p>}
 <div className="email-alt"><a className="email-telegram" href={telegramOnboardingLink(onboardingCode)||telegramSigninLink}>{codeRejected?"Get a fresh Telegram link":"Restart Telegram sign-in"}</a>
 </div>
 </section></div><AccessDock/></main>;
}

function FounderPairing({init,onPaired}:{init:string;onPaired:()=>void}){
 const [enabled,setEnabled]=useState(false),[busy,setBusy]=useState(false);
 const [paired,setPaired]=useState(false),[note,setNote]=useState("");
 useEffect(()=>{
  const controller=new AbortController();
  void fetch("/api/telegram-founder-pairing",{cache:"no-store",signal:controller.signal})
   .then(async response=>response.ok?await response.json() as {enabled?:boolean}:null)
   .then(value=>{if(!controller.signal.aborted)setEnabled(value?.enabled===true);})
   .catch(()=>{});
  return ()=>controller.abort();
 },[]);
 if(!enabled)return null;
 const redeem=async(event:FormEvent<HTMLFormElement>)=>{
  event.preventDefault();
  if(busy||paired)return;
  const form=event.currentTarget;
  const code=String(new FormData(form).get("code")||"").trim();
  form.reset();
  setBusy(true);setNote("");
  try{
   const response=await fetch("/api/telegram-founder-pairing",{
    method:"POST",headers:{"content-type":"application/json","authorization":"tma "+init},body:JSON.stringify({code})
   });
   const result=await response.json() as {paired?:boolean;error?:string};
   if(!response.ok||result.paired!==true)throw new Error(result.error||"Founder pairing could not finish.");
   setPaired(true);onPaired();
   setNote("Founder account paired. Choose Sign in on the website to open your workspace.");
  }catch(error){setNote(error instanceof Error?error.message:"Founder pairing could not finish.");}
  finally{setBusy(false);}
 };
 return <details>
  <summary>Pair a founder account</summary>
  {!paired&&<form className="member-form" onSubmit={event=>void redeem(event)}>
   <p>Use the one-time code sent privately by your deployment operator.</p>
   <label>Founder pairing code <input name="code" type="password" required minLength={71} maxLength={71}
    autoComplete="off" autoCapitalize="none" spellCheck={false}/></label>
   <button type="submit" className="member-secondary" disabled={busy}>{busy?"Pairing…":"Pair this account"}</button>
  </form>}
  <p role="status">{note}</p>
 </details>;
}

export function OpenWebsite({init,onboardingCode=""}:{init:string;onboardingCode?:string}){
 const [signin,setSignin]=useState<{url:string;pin:string}|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const online=useOnline();
 useEffect(()=>{
  if(!signin)return;
  const timer=window.setTimeout(()=>{
   setSignin(null);
   setError("This sign-in link expired. Get a new code to continue.");
  },90_000);
  return ()=>window.clearTimeout(timer);
 },[signin]);
 const prepare=async()=>{
  setBusy(true);setError("");
  try{
   const {code,pin}=await telegramWeb("issue",init,onboardingCode?{onboardingCode}:undefined);
   if(!code||!/^[0-9a-f]{64}$/.test(code)||!pin||!/^[0-9a-f]{8}$/.test(pin))throw new Error("No sign-in link was returned.");
   const destination=new URL("/sign-in/telegram#"+code,window.location.origin);
   if(telegramOnboardingLink(onboardingCode))destination.searchParams.set("join",onboardingCode);
   const returnTo=safeAppDestination(location.pathname+location.search+location.hash);if(returnTo)destination.searchParams.set("return",returnTo);
   setSignin({url:destination.href,pin});
  }catch(e){setError(e instanceof Error?e.message:"Could not prepare sign-in.");}
  finally{setBusy(false);}
 };
 return <div>{signin&&<><p>Enter <strong>{signin.pin}</strong> on the website within 90 seconds. Don’t share this code.</p><a className="member-primary" href={signin.url} target="_blank" rel="noopener noreferrer" onClick={event=>{
  const web=window.Telegram?.WebApp;
  if(web?.openLink){
   try{web.openLink(signin.url);event.preventDefault();}
   catch{/* The link still opens through the browser. */}
  }
 }}>Continue securely on the website</a></>}
 <button type="button" className="member-primary" disabled={busy||!online} onClick={()=>void prepare()}>{busy?"Preparing…":signin?"Get a new code":"Sign in on the website"}</button>{error&&<p role="alert">{error}</p>}<FounderPairing init={init} onPaired={()=>setSignin(null)}/></div>;
}
