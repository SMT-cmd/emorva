import {useEffect,useState} from "react";
import {readAccountJson,useOnline} from "./ExperienceState";

type Preference={enabled:boolean;linked:boolean;optedIn:boolean};
export default function NotificationPreference({init}:{init:string}){
 const online=useOnline(),[value,setValue]=useState<Preference|null>(null),[busy,setBusy]=useState(false),[note,setNote]=useState("");
 const headers={"content-type":"application/json",...(init?{authorization:"tma "+init}:{})};
 useEffect(()=>{let live=true;void readAccountJson<Preference>("/api/notification-preferences",{headers})
  .then(p=>{if(live&&p.enabled)setValue(p);}).catch(()=>{});return ()=>{live=false;};},[init]);
 if(!value)return null;
 return <div><h3>Telegram updates</h3><p>Optional, discreet notices from Emorva. No profiles or contact details are included.</p>
 <button type="button" className="member-secondary" disabled={busy||!online||(!value.linked&&!value.optedIn)} onClick={()=>{
  if(busy||!online)return;
  setBusy(true);setNote("");
  void readAccountJson<Preference>("/api/notification-preferences",{method:"POST",headers,body:JSON.stringify({optedIn:!value.optedIn})})
   .then(p=>{setValue(p);setNote(p.optedIn?"Telegram updates turned on.":"Telegram updates turned off.");})
   .catch(e=>setNote(e.message)).finally(()=>setBusy(false));
 }}>{value.optedIn?"Turn updates off":"Turn updates on"}</button>
 {!value.linked&&<p>Link Telegram to turn on updates.</p>}{note&&<p role="status">{note}</p>}</div>;
}
