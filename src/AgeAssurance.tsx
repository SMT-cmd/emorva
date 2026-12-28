import {supportUrl} from "../shared/support-contact";
import {requestAgeJourney,mayRefreshPendingAgeResult,mayPollAgeResult,ageJourneyReturnPath,isCrownAgeJourney} from "../shared/age-verification-journey";
import {PendingMoment} from "./CompletionDialog";
import {useCallback,useEffect,useRef,useState,type FormEvent} from "react";
import {ExperienceError,Notice,readAccountJson,useOnline} from "./ExperienceState";
import "./age-declaration.css";

type AssuranceState="unverified"|"pending"|"passed"|"failed"|"expired"|"capacity";
type Assurance={enabled?:boolean;mode?:"declaration";state?:AssuranceState;url?:string;retryAt?:number;canonicalStartUrl?:string};

type DeclarationStatus="disabled"|"loading"|"needed"|"recorded"|"unavailable"|"save-uncertain";
const declarationEndpoint="/api/age-declaration";

export function AgeDeclaration({init=""}:{init?:string}){
 const authorization:Record<string,string>=init?{authorization:"tma "+init}:{};
 const online=useOnline();
 const [status,setStatus]=useState<DeclarationStatus>("loading");
 const [probe,setProbe]=useState(0);
 const [age,setAge]=useState("");
 const [confirmed,setConfirmed]=useState(false);
 const [fieldError,setFieldError]=useState<"age"|"confirmation"|null>(null);
 const [saving,setSaving]=useState(false);
 const sending=useRef(false);
 const focusResult=useRef(false);
 const resultRegion=useRef<HTMLDivElement>(null);
 const ageField=useRef<HTMLInputElement>(null);
 const confirmationField=useRef<HTMLInputElement>(null);

 useEffect(()=>{
  if(!online)return;
  let current=true;
  void readAccountJson<{recorded?:boolean;enabled?:boolean}>(declarationEndpoint,{cache:"no-store",headers:authorization}).then(value=>{
   if(value?.enabled===false){if(current)setStatus("disabled");return;}
   if(typeof value?.recorded!=="boolean")throw new Error("Declaration status unavailable.");
   if(current)setStatus(existing=>existing==="loading"?value.recorded?"recorded":"needed":existing);
  }).catch(()=>{
   if(current)setStatus(existing=>existing==="loading"?"unavailable":existing);
  });
  return ()=>{current=false;};
 },[online,probe,init]);

 useEffect(()=>{
  if(status==="recorded"){
   setAge("");
   setConfirmed(false);
  }
  if(focusResult.current&&(status==="recorded"||status==="save-uncertain"||status==="unavailable")){
   focusResult.current=false;
   resultRegion.current?.focus();
  }
  if(focusResult.current&&status==="needed"){
   focusResult.current=false;
   ageField.current?.focus();
  }
 },[status]);

 function checkDeclaration(){
  focusResult.current=true;
  setStatus("loading");
  setProbe(n=>n+1);
 }

 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(status!=="needed"||sending.current||!online)return;
  const years=age.trim();
  if(!/^[0-9]{2}$/.test(years)||Number(years)<18){
   setFieldError("age");
   ageField.current?.focus();
   return;
  }
  if(!confirmed){
   setFieldError("confirmation");
   confirmationField.current?.focus();
   return;
  }
  sending.current=true;
  focusResult.current=true;
  setSaving(true);
  setFieldError(null);
  try{
   const result=await readAccountJson<{recorded:boolean}>(declarationEndpoint,{
    method:"POST",headers:{...authorization,"content-type":"application/json"},body:JSON.stringify({age:Number(years),confirmed:true}),
   });
   if(result?.recorded!==true)throw new Error("Declaration could not be confirmed.");
   setStatus("recorded");
  }catch{
   setStatus("save-uncertain");
  }finally{
   sending.current=false;
   setSaving(false);
  }
 }

 if(status==="disabled")return null;
 return <section className="account-age-declaration" aria-labelledby="account-age-declaration-title">
  <h3 id="account-age-declaration-title">Age declaration</h3>
  {status==="recorded"?<div tabIndex={-1} ref={resultRegion}><Notice kind="success" title="Declaration recorded" detail="Your age hasn’t been independently verified. The declaration does not unlock member search, matching, payments or media sharing."/></div>:
   <>
    <p>Confirm that you’re 18 or older. We save your confirmation, not the age you enter. This does not verify your age.</p>
    {!online&&<Notice kind="info" title="You’re offline." detail="Reconnect to check or save your declaration."/>}
    {status==="loading"&&online&&<Notice kind="loading" title="Checking your declaration…"/>}
    {status==="unavailable"&&<div tabIndex={-1} ref={resultRegion}><Notice kind="error" title="Couldn’t check your declaration." onRetry={checkDeclaration} retryLabel="Check declaration" disabled={!online}/></div>}
    {status==="save-uncertain"&&<div tabIndex={-1} ref={resultRegion}><Notice kind="error" title="We couldn’t confirm your declaration was saved." detail="Check before submitting again." onRetry={checkDeclaration} retryLabel="Check declaration" disabled={!online}/></div>}
    {status==="needed"&&<form noValidate onSubmit={submit} aria-busy={saving}>
     <label className="account-age-field">
      <span>Age (in years)</span>
      <input ref={ageField} type="text" inputMode="numeric" autoComplete="off" pattern="[0-9]{2}" required
       value={age} disabled={saving} aria-invalid={fieldError==="age"||undefined}
       aria-describedby={fieldError==="age"?"account-age-error":undefined}
       onChange={e=>{setAge(e.target.value);if(fieldError==="age")setFieldError(null);}}/>
     </label>
     <label className="account-age-confirmation">
      <input ref={confirmationField} type="checkbox" required checked={confirmed} disabled={saving}
       aria-invalid={fieldError==="confirmation"||undefined}
       aria-describedby={fieldError==="confirmation"?"account-age-error":undefined}
       onChange={e=>{setConfirmed(e.target.checked);if(fieldError==="confirmation")setFieldError(null);}}/>
      <span>I confirm I’m 18 or older.</span>
     </label>
     {fieldError&&<p id="account-age-error" className="account-age-error" role="alert">
      {fieldError==="age"?"Enter an age from 18 to 99 in whole years.":"Check the box to confirm you’re 18 or older."}
     </p>}
     <button type="submit" className="member-primary" disabled={saving||!online}>{saving?"Saving…":"Save declaration"}</button>
    </form>}
   </>}
 </section>;
}

const endpoint="/api/age-assurance";
const checks=new Set<AssuranceState>(["unverified","pending","passed","failed","expired","capacity"]);
const asState=(state:AssuranceState|undefined):AssuranceState=>state&&checks.has(state)?state:"unverified";

export function isAgeCheckReturn(value:Location|URL=window.location){
 const query=new URLSearchParams(value.search);
 return /^\/app\/?$/.test(value.pathname)&&query.get("age-check")==="return";
}

function verificationUrl(value:unknown){
 if(typeof value!=="string")return "";
 try{
  const url=new URL(value);
  if(url.protocol==="https:"&&url.origin!==location.origin&&!url.username&&!url.password)return url.href;
 }catch{/* Keep the browser on Emorva if the provider link is not usable. */}
 return "";
}

function canonicalVerificationUrl(value:unknown){
 const external=verificationUrl(value);
 if(!external)return "";
 const url=new URL(external);
 return url.pathname==="/app"&&url.search==="?view=profile"&&url.hash==="#age-verification"?url.href:"";
}

const messages:Record<AssuranceState,{title:string;detail:string}>={
 unverified:{title:"Confirm you’re 18 or older",detail:"ProofAge checks a supported photo ID and a live selfie in its own secure window. Emorva uses the 18+ decision, not your ID image or date of birth. You don’t pay Emorva for this check."},
 pending:{title:"Age check in progress",detail:"Finish your check with ProofAge and return to Emorva. We’ll check your result automatically."},
 passed:{title:"Your age check passed",detail:"Emorva is checking whether your account now has access to adult features."},
 failed:{title:"Age wasn’t confirmed",detail:"You can still sign in and edit your profile. Adult features stay locked. Try again when you’re ready."},
 expired:{title:"Your verification session expired",detail:"A session lasts 20 minutes. You can start again; your existing account and profile are saved."},
 capacity:{title:"Free age checks are temporarily full",detail:"You don’t need to pay or send documents to an agent. Try again when free verification is available."},
};

export default function AgeAssurance({onVerified,returned=false}:{onVerified:()=>Promise<boolean>;returned?:boolean}){
 const online=useOnline();
 const [enabled,setEnabled]=useState<boolean|null>(null);
 const [state,setState]=useState<AssuranceState>("unverified");
 const [link,setLink]=useState("");
 const [canonicalStart,setCanonicalStart]=useState("");
 const [retryAt,setRetryAt]=useState(0);
 const [waiting,setWaiting]=useState(false);
 const [busy,setBusy]=useState<"load"|"begin"|"check"|null>(null);
 const [backgroundCheck,setBackgroundCheck]=useState(false);
 const [error,setError]=useState("");
 const [syncNeeded,setSyncNeeded]=useState(false);
 const readReturn=useRef(returned);
 const inFlight=useRef(false);
 const active=useRef(true);
 const resume=useRef(false);
 const latestState=useRef(state);
 const verifiedCallback=useRef(onVerified);
 const title=useRef<HTMLHeadingElement>(null);
 const lastAutoCheck=useRef(0);
 const reviewChecksRemaining=useRef(returned?4:0);
 const openProvider=useCallback((url:string)=>{
  resume.current=true;readReturn.current=true;reviewChecksRemaining.current=4;
  const fromCrown=new URLSearchParams(location.search).get("from")==="crown";
  if(fromCrown)try{sessionStorage.setItem("emorva-crown-journey","1");}catch{}
  history.replaceState(history.state,"","/app?view=profile&age-check=return"+(fromCrown?"&from=crown":"")+"#age-verification");
  window.location.assign(url);
 },[]);
 const alive=()=>active.current;

 useEffect(()=>{verifiedCallback.current=onVerified;},[onVerified]);
 useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
 useEffect(()=>{
  if(!retryAt||retryAt*1000<=Date.now()){setWaiting(false);return;}
  setWaiting(true);
  const timer=window.setTimeout(()=>setWaiting(false),Math.min(retryAt*1000-Date.now(),2_147_483_647));
  return ()=>window.clearTimeout(timer);
 },[retryAt]);
 useEffect(()=>{if(returned&&enabled===true)title.current?.focus();},[returned,enabled]);

 const run=useCallback(async (action:"load"|"begin"|"check",background=false)=>{
  if(!online||inFlight.current)return;
  inFlight.current=true;
  setBusy(action);setBackgroundCheck(background);setError("");
  const request=(operation?:"begin"|"check")=>readAccountJson<Assurance>(endpoint,{
   credentials:"same-origin",cache:"no-store",
   ...(operation?{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:operation})}:{}),
  },12_000);
  function clearReturn(){
   if(!readReturn.current)return;
   readReturn.current=false;
   if(isAgeCheckReturn()){let saved=false;try{saved=sessionStorage.getItem("emorva-crown-journey")==="1";}catch{}history.replaceState(history.state,"",ageJourneyReturnPath(isCrownAgeJourney(location.search,saved)));}
  }
  try{
   // Reconcile a pending result before reopening the same invitation. The
   // server alone determines whether the attempt passed or expired.
   let value=await requestAgeJourney(action,latestState.current,request);
   if(!alive())return;
   if(action==="load"){
    const showProvider=value.enabled===true&&value.mode!=="declaration";
    setEnabled(showProvider);
    setCanonicalStart(showProvider?canonicalVerificationUrl(value.canonicalStartUrl):"");
    if(!showProvider){clearReturn();return;}
    // Reopening the app or returning with a lost redirect marker must still
    // reconcile the signed-in member's saved attempt. No client marker is proof.
    if(value.state==="pending"){
     latestState.current="pending";setState("pending");
     lastAutoCheck.current=Date.now();
     setBusy("check");
     value=await request("check");
    }
   }else setEnabled(true);
   if(!alive())return;
   clearReturn();
   const next=asState(value.state);
   latestState.current=next;
   setState(next);
   setRetryAt(next==="capacity"&&Number.isSafeInteger(value.retryAt)?value.retryAt!:0);
   setSyncNeeded(false);
   if(next!=="pending")setLink("");
   if(action==="begin"&&next==="pending"){
    const externalUrl=verificationUrl(value.url);
    setLink(externalUrl);
    if(!externalUrl)setError("The verification link couldn’t be opened. Get a new link or check your result.");
    else{
     // The member explicitly pressed Start. Open the provider in the same tab
     // immediately instead of making them find and tap a second button.
     try{openProvider(externalUrl);}catch{setError("Tap Continue to verification to open the secure provider.");}
    }
   }
   if(next==="passed"){
    const synced=await verifiedCallback.current().catch(()=>false);
    if(alive())setSyncNeeded(!synced);
   }
  }catch(failure){
   if(!alive())return;
   if(failure instanceof ExperienceError&&failure.status===429){
    clearReturn();
    latestState.current="capacity";setEnabled(true);setState("capacity");setLink("");
   }else if(failure instanceof ExperienceError&&failure.status===401){
    setError("Sign in to Emorva again before checking your age status.");
   }else if(failure instanceof ExperienceError&&failure.status===409){
    setError("A check is already open. Check its result or wait until it expires before starting again.");
   }else{
    setError(action==="begin"?"Couldn’t start an age check. Try again shortly.":"Couldn’t confirm your age-check status. Try again when connected.");
   }
  }finally{
   inFlight.current=false;
   if(alive())setBusy(null);
  }
 },[online,openProvider]);

 useEffect(()=>{if(online)void run("load",true);},[online,run]);
 useEffect(()=>{
  function checkOnReturn(){
   // A mobile browser can lose its in-memory navigation flag. Refresh on
   // resume anyway, but coalesce focus/visibility/pageshow duplicate events.
   if(!mayRefreshPendingAgeResult(document.visibilityState==="visible",latestState.current,inFlight.current,resume.current,Date.now()-lastAutoCheck.current))return;
   resume.current=false;lastAutoCheck.current=Date.now();void run("check",true);
  }
  function visible(){
   if(document.visibilityState==="visible")checkOnReturn();
  }
  function pageShown(event:PageTransitionEvent){
   if(event.persisted&&latestState.current==="pending")resume.current=true;
   checkOnReturn();
  }
  const poll=window.setInterval(()=>{
   if(!online||!mayPollAgeResult(document.visibilityState==="visible",latestState.current,inFlight.current,reviewChecksRemaining.current,Date.now()-lastAutoCheck.current))return;
   reviewChecksRemaining.current--;lastAutoCheck.current=Date.now();void run("check",true);
  },5000);
  document.addEventListener("visibilitychange",visible);
  window.addEventListener("focus",checkOnReturn);
  window.addEventListener("pageshow",pageShown);
  return ()=>{
   window.clearInterval(poll);
   document.removeEventListener("visibilitychange",visible);
   window.removeEventListener("focus",checkOnReturn);
   window.removeEventListener("pageshow",pageShown);
  };
 },[run,online]);

 const locked=!!busy||!online;
 const show=enabled!==false&&(enabled===true||returned||!!error);
 const startLabel=state==="pending"?"Get verification link":state==="unverified"?"Start age verification":"Try age verification again";
 return <>
  {state!=="passed"&&<AgeDeclaration/>}
  {show&&<section id="age-verification" aria-label="Age verification" className="age-assurance remote-age-check">
   <h3 ref={title} tabIndex={-1}>Verify your age</h3>
   {!online&&<Notice kind="info" title="You’re offline." detail="Reconnect to start a check or see your result."/>}
   {busy&&!backgroundCheck&&(busy==="begin"||busy==="check")?<PendingMoment title={busy==="begin"?"Preparing a secure age check…":"Checking with the verification provider…"} detail="Your age check must be confirmed by the provider."/>:busy?<Notice kind="loading" title="Checking with the verification provider…" detail="You can continue with your private profile while this checks."/>:null}
   {enabled===true&&
     <Notice kind={state==="passed"?"info":state==="capacity"?"locked":"info"} {...messages[state]}/>}
   {enabled===true&&state!=="passed"&&<p className="member-note">You can keep using your account without starting this check. <a href="/privacy#age-check-privacy">How age-check data is handled</a>.</p>}
   {state==="capacity"&&waiting&&<p>Try again after <time dateTime={new Date(retryAt*1000).toISOString()}>{new Date(retryAt*1000).toLocaleString([], {dateStyle:"medium",timeStyle:"short"})}</time>.</p>}
   {error&&<Notice kind="error" title={error}/>}
   {(error||state==="failed"||state==="expired"||state==="capacity")&&<p className="member-note"><a href={supportUrl} target="_blank" rel="noopener noreferrer">Need help? Contact Emorva Support</a>.</p>}
   {syncNeeded&&<Notice kind="info" title="Your account status hasn’t updated yet." detail="Check your result again. You don’t need to redo verification."/>}
   <div className="member-action-row">
    {enabled===null&&error&&<button className="member-secondary" type="button" disabled={locked} onClick={()=>void run("load")}>Try loading again</button>}
    {enabled===true&&state!=="passed"&&canonicalStart&&<div>
     <p>Start new checks on Emorva’s main website so you return to the same sign-in. Use your existing account there.</p>
     <a className="member-secondary" href={canonicalStart} rel="noreferrer">Open Emorva to verify</a>
    </div>}
    {enabled===true&&state!=="passed"&&!link&&!canonicalStart&&<button className="member-secondary" type="button" disabled={locked||waiting} onClick={()=>void run("begin")}>{startLabel}</button>}
    {link&&online&&!busy&&<a className="member-primary" href={link} rel="noreferrer" referrerPolicy="no-referrer" onClick={event=>{
     event.preventDefault();openProvider(link);
    }}>Continue to verification</a>}
    {enabled===true&&(state==="pending"||syncNeeded)&&<button className="member-secondary" type="button" disabled={locked} onClick={()=>void run("check")}>Check verification</button>}
   </div>
  </section>}
 </>;
}
