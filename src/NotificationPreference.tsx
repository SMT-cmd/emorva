import {useEffect,useState} from "react";
import {readAccountJson,useOnline} from "./ExperienceState";

type Preference={enabled:boolean;linked:boolean;optedIn:boolean};
export default function NotificationPreference({init}:{init:string}){
 const online=useOnline(),[value,setValue]=useState<Preference|null>(null),[busy,setBusy]=useState(false),[note,setNote]=useState("");
 const [retry,refresh]=useState(0),[failed,setFailed]=useState(false);
 const headers={"content-type":"application/json",...(init?{authorization:"tma "+init}:{})};
 useEffect(()=>{let live=true;setFailed(false);void readAccountJson<Preference>("/api/notification-preferences",{headers})
  .then(p=>{if(live){if(p.enabled)setValue(p);else setFailed(true);}}).catch(()=>{if(live)setFailed(true);});return ()=>{live=false;};},[init,retry]);
 if(!value)return failed?<div><p role="status">Telegram settings are unavailable. Your preferences haven’t changed.</p><button className="member-secondary" type="button" disabled={!online} onClick={()=>refresh(n=>n+1)}>Try again</button></div>:<p role="status">Checking Telegram settings…</p>;
 return <div><h3>Telegram updates</h3><p>Receive connection updates and any photos or videos your match chooses to share after payment. Your contact details stay private.</p>
 <button type="button" className="member-secondary" disabled={busy||!online||(!value.linked&&!value.optedIn)} onClick={()=>{
  if(busy||!online)return;
  setBusy(true);setNote("");
  void readAccountJson<Preference>("/api/notification-preferences",{method:"POST",headers,body:JSON.stringify({optedIn:!value.optedIn})})
   .then(p=>{setValue(p);setNote(p.optedIn?"Telegram updates turned on.":"Telegram updates turned off.");})
   .catch(e=>setNote(e.message)).finally(()=>setBusy(false));
 }}>{value.optedIn?"Turn updates off":"Turn updates on"}</button>
 {!value.linked&&<p>Link Telegram to turn on updates.</p>}{note&&<p role="status">{note}</p>}</div>;
}
