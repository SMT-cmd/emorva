import BrandLockup,{BrandMark,BrandWordmark} from "./BrandLockup";
import {useEffect,useRef,useState} from "react";
import AccessDock from "./AccessDock";
import {StateGlyph} from "./ExperienceState";
import "./app-chrome.css";

/** Decoration only. Never delays rendering or intercepts input. */
export function Ambient(){
 return <div className="app-ambient" aria-hidden="true"><span/><span/><span/>{Array.from({length:9},(_,index)=><i key={index}/>)}</div>;
}
const heartPath="M75 118S28 90 28 56a24 24 0 0 1 47-9 24 24 0 0 1 47 9c0 34-47 62-47 62z";
export function WelcomeHeart(){
 return <div className="welcome-heart" aria-hidden="true"><svg viewBox="0 0 150 150" fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round"><path d={heartPath}/></svg></div>;
}
/** A real account request owns this state; no minimum display time or simulated progress. */
export function BootState({title,branded=false}:{title:string;branded?:boolean}){
 return <section className={"app-boot-state"+(branded?" app-brand-opening":"")} role="status" aria-live="polite">
  <div className="app-boot-art" aria-hidden="true"><span className="app-boot-flare"/><i/><i/><i/><i/><svg className="app-boot-heart" viewBox="0 0 150 150" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round"><path pathLength="100" d={heartPath}/></svg><BrandMark size={48} className="app-boot-mark"/></div>
  {branded&&<div className="app-opening-wordmark" aria-hidden="true"><BrandWordmark/></div>}<strong>{title}</strong>{!branded&&<><p>Connecting securely to Emorva.</p><span className="app-boot-track" aria-hidden="true"/></>}
 </section>;
}
/** Public legal documents remain public; private screens use contextual help. */
import {isTelegramMiniApp} from "./InstallEmorva";
export function AppHelp({homeHref="/app"}:{homeHref?:string}={}){
 return <details className="app-help"><summary>Help</summary><nav aria-label="Help and legal"><a href={homeHref}>Home</a>{!isTelegramMiniApp()&&<a href="/crown">Emorva Crown</a>}<a href="/safety">Safety &amp; support</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/how-it-works">How it works</a><a href="/about">About Emorva</a><a href="/creators">Creators</a></nav></details>;
}
export function AppMissing(){
 const heading=useRef<HTMLHeadingElement>(null);
 useEffect(()=>{document.title="Page Not Found | Emorva";heading.current?.focus();},[]);
 return <main className="member-app app-access-screen app-system-screen"><Ambient/><div className="app-access-stage">
  <header className="app-system-brand"><a href="/app"><BrandLockup/></a></header>
  <section className="app-system-body" aria-labelledby="app-missing-title"><div className="app-system-art"><StateGlyph kind="missing"/></div>
   <p className="app-system-code">404 · Page not found</p><h1 id="app-missing-title" ref={heading} tabIndex={-1}>We can’t find that page</h1><p>The link may be old or mistyped.</p><a className="member-primary" href="/app">Back to app</a>
  </section></div><AccessDock/></main>;
}
/** Network restoration is an informational event, never a replay of a write. */
export function ReconnectNotice(){
 const [restored,setRestored]=useState(false);
 useEffect(()=>{
  const online=()=>setRestored(true),offline=()=>setRestored(false);
  window.addEventListener("online",online);window.addEventListener("offline",offline);
  return ()=>{window.removeEventListener("online",online);window.removeEventListener("offline",offline);};
 },[]);
 return restored?<div className="app-reconnected" role="status"><span>Connection restored. Refresh your information before resubmitting anything.</span><button type="button" onClick={()=>setRestored(false)}>Dismiss</button></div>:null;
}
