import {useEffect,useState} from "react";
import "./whatsapp-group.css";
type Setting={invite:string|null;revision:number};
const endpoint="/api/whatsapp?manage=1";
export default function WhatsAppGroup(){
 const [current,setCurrent]=useState<Setting>(),[draft,edit]=useState(""),[busy,setBusy]=useState(false),[notice,say]=useState(""),[confirm,ask]=useState(false);
 async function update(action:"load"|"save"|"remove"){
  setBusy(true);say("");ask(false);
  try{
   const res=await fetch(endpoint,{cache:"no-store",signal:AbortSignal.timeout(12000),...(action==="load"?{}:{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({revision:current?.revision,...(action==="remove"?{remove:true}:{invite:draft.trim()})})})});
   const data=await res.json() as Setting & {error?:string};
   if(!res.ok||typeof data.revision!=="number"){say(data.error||"Couldn’t confirm the change. Reload the setting.");return}
   setCurrent(data);edit(data.invite||"");
   if(action!=="load")say(data.invite?"Saved. The bot now opens this group.":"Link removed. The bot now opens support.");
  }catch{say("Couldn’t confirm the current link. Reload the setting.")}
  finally{setBusy(false)}
 }
 useEffect(()=>{void update("load")},[]);
 return <details className="journey-box wa-group" id="whatsapp-group">
  <summary>WhatsApp group <span>{current?current.invite?"Connected":"Add link":"Settings"}</span></summary>
  <p>Anyone who taps the WhatsApp button in the Telegram bot or channel welcome can use this invite. Without a link, the button opens support.</p>
  <form onSubmit={e=>{e.preventDefault();void update("save")}}>
   <label htmlFor="wa-invite">Group invite link</label>
   <input id="wa-invite" type="url" inputMode="url" required maxLength={512} placeholder="https://chat.whatsapp.com/…" autoComplete="off" spellCheck={false} value={draft} disabled={busy||!current} onChange={e=>{edit(e.target.value);ask(false);say("")}}/>
   <p>In WhatsApp, tap the group name, choose Invite via link and copy the link.</p>
   <div className="journey-links">
    <button className="wa-save" type="submit" disabled={busy||!current||!draft.trim()||draft.trim()===current?.invite}>{busy?"Working…":"Save link"}</button>
    {current?.invite&&<><a href="/api/whatsapp" target="_blank" rel="noreferrer">Test saved link ↗</a>
    <button type="button" disabled={busy} onClick={()=>ask(true)}>Remove link</button></>}
    <button type="button" disabled={busy} onClick={()=>void update("load")}>Reload</button>
   </div>
  </form>
  {confirm&&<div className="journey-links"><p>Switch the bot back to support? The invite itself will still work until you reset it in WhatsApp.</p><button disabled={busy} onClick={()=>void update("remove")}>Yes, remove</button><button onClick={()=>ask(false)}>Cancel</button></div>}
  <p role="status">{notice}</p>
 </details>
}
