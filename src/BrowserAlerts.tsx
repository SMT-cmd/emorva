import {useEffect,useState} from "react";
import {readAccountJson} from "./ExperienceState";
type Setup={member:string;key:string;enabled:boolean};
const url="/api/browser-alerts";
const post=(member:string,action:string,endpoint:string)=>readAccountJson<{active:boolean}>(url,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({member,action,endpoint})});
export default function BrowserAlerts(){
 const [config,setConfig]=useState<Setup>(),[reg,setReg]=useState<ServiceWorkerRegistration>();
 const [active,setActive]=useState(false),[busy,setBusy]=useState(false),[note,setNote]=useState(""),[attempt,retry]=useState(0);
 const supported=window.isSecureContext&&"serviceWorker" in navigator&&"PushManager" in window&&"Notification" in window;
 useEffect(()=>{
  if(!supported)return;
  let alive=true;
  async function init(){
   const setup=await readAccountJson<Setup>(url,{cache:"no-store"});
   if(!setup.enabled)throw Error();
   const worker=await navigator.serviceWorker.register("/emorva-sw.js",{updateViaCache:"none"});
   if(!worker.active)await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(reject,10000))]);
   const sub=await worker.pushManager.getSubscription();
   const linked=sub&&(await post(setup.member,"status",sub.endpoint)).active;
   if(alive){setConfig(setup);setReg(worker);setActive(!!linked);setNote("")}
  }
  void init().catch(()=>{if(alive)setNote("Couldn’t load browser alerts.")});
  return ()=>{alive=false};
 },[attempt,supported]);
 async function update(action:"on"|"off"|"test"){
  if(!reg||!config||busy)return;
  setBusy(true);setNote("");
  try{
   if(action==="on"&&await Notification.requestPermission()!=="granted"){setNote("Allow notifications in your browser’s site settings.");return}
   let sub=await reg.pushManager.getSubscription();
   if(action==="on"){
    const key=Uint8Array.from(atob(config.key.replaceAll("-","+").replaceAll("_","/")),c=>c.charCodeAt(0));
    if(sub&&String(new Uint8Array(sub.options.applicationServerKey||new ArrayBuffer(0)))!==String(key)){
     await sub.unsubscribe();sub=null;
    }
    sub??=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
   }
   if(!sub){setActive(false);setNote("Alerts are off on this device.");return}
   const result=await post(config.member,action,sub.endpoint);
   setActive(result.active);
   if(action==="off")await sub.unsubscribe();
   setNote(action==="test"?"Test accepted. Check your notifications.":result.active?"Alerts are on for this device.":"Alerts are off.");
  }catch(e){setNote(e instanceof Error&&e.name!=="AbortError"?e.message:"Couldn’t update alerts. Try again.")}
  finally{setBusy(false)}
 }
 return <section aria-label="Browser alerts"><h3>Browser alerts</h3>
 {!supported?<p>Use a supported browser. On iPhone, add Emorva to your Home Screen and open it there.</p>:<>
 <p>Get a private alert for requests and replies on this device.</p>
 {reg?<div className="task-actions"><button className="member-primary" type="button" disabled={busy} onClick={()=>void update(active?"off":"on")}>{active?"Turn off alerts":"Turn on alerts"}</button>
 {active&&<button type="button" className="member-secondary" disabled={busy} onClick={()=>void update("test")}>Send test alert</button>}</div>:note?<button className="member-secondary" onClick={()=>{setNote("");retry(n=>n+1)}}>Retry</button>:<p>Checking this device…</p>}
 <p role="status">{busy?"Updating…":note}</p></>}
 </section>
}
