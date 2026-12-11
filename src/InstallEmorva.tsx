import {useState,useSyncExternalStore} from "react";
import "./install-emorva.css";

type InstallRequest=Event&{
  prompt:()=>Promise<void>;
  userChoice:Promise<{outcome:"accepted"|"dismissed"}>;
};

const installedMode=window.matchMedia("(display-mode: standalone)");
let installRequest:InstallRequest|null=null;
let installedByEvent=false;
const listeners=new Set<()=>void>();
const refresh=()=>listeners.forEach(listener=>listener());

window.addEventListener("beforeinstallprompt",event=>{
  if(isTelegramMiniApp())return;
  event.preventDefault();
  installRequest=event as InstallRequest;
  refresh();
});
window.addEventListener("appinstalled",()=>{
  installedByEvent=true;
  installRequest=null;
  refresh();
});
installedMode.addEventListener?.("change",refresh);
function subscribe(listener:()=>void){
  listeners.add(listener);
  return ()=>{listeners.delete(listener);};
}
function snapshot(){
  if(installedByEvent||installedMode.matches||(navigator as Navigator&{standalone?:boolean}).standalone===true)return "installed";
  return installRequest?"prompt":"instructions";
}

const launchKey=/(?:^|[#?&])tgWebApp(?:Data|Version|Platform|StartParam)=/;
const sessionKey="emorva:telegram-launch";
export function isTelegramMiniApp(){
  if(!/^\/app(?:\/|$)/.test(window.location.pathname))return false;
  if(window.Telegram?.WebApp?.initData||launchKey.test(window.location.hash)||launchKey.test(window.location.search))return true;
  if(window.self!==window.top&&/^https:\/\/web\.telegram\.org(?:\/|$)/.test(document.referrer))return true;
  try{return window.sessionStorage.getItem(sessionKey)==="yes";}catch{return false;}
}
export function rememberTelegramLaunch(){
  if(!window.Telegram?.WebApp?.initData)return;
  try{window.sessionStorage.setItem(sessionKey,"yes");}catch{/* Storage may be disabled. */}
}

export default function InstallEmorva(){
  const mode=useSyncExternalStore(subscribe,snapshot,snapshot);
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  if(mode==="installed"||isTelegramMiniApp()||window.self!==window.top)return null;
  async function install(){
    const request=installRequest;
    if(!request||busy)return;
    setBusy(true);
    setMessage("");
    try{
      await request.prompt();
      const {outcome}=await request.userChoice;
      if(outcome==="accepted"){installedByEvent=true;}
      else setMessage("No problem. You can keep using Emorva in this browser.");
    }catch{
      setMessage("The install prompt isn’t available. Use your browser’s menu instead.");
    }finally{
      installRequest=null;
      setBusy(false);
      refresh();
    }
  }
  return <details className="emorva-install">
    <summary>Add Emorva to your home screen</summary>
    <div className="emorva-install-content">
      <p>Open Emorva from your home screen. Installation is optional; you can keep using Emorva in your browser.</p>
      {mode==="prompt"
        ? <button type="button" className="emorva-install-button" disabled={busy} onClick={()=>void install()}>Install Emorva</button>
        : <ul>
          <li><strong>iPhone or iPad:</strong> Open this page in Safari, tap Share, then Add to Home Screen.</li>
          <li><strong>Android:</strong> Open your browser menu and choose Install app or Add to Home screen, if offered.</li>
        </ul>}
      {message&&<p role="status">{message}</p>}
    </div>
  </details>;
}
