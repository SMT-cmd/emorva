import {useEffect,useState,type FormEvent} from "react";
import {ExperienceError,readAccountJson,useOnline} from "./ExperienceState";

type Contacts={telegram:string;whatsapp:string;snapchat:string};
type Result={available:boolean;state?:"pending_payment"|"completed";own?:Partial<Contacts>|null;peer?:Partial<Contacts>|null};
const empty=():Contacts=>({telegram:"",whatsapp:"",snapchat:""});
const errorText=(error:unknown)=>error instanceof Error?error.message:"Emorva could not confirm this choice.";
const endpoint="/api/introduction-contacts";

export function WebsiteIntroductionContacts({connectionId,completed}:{connectionId:string;completed?:boolean}){
 return <ContactForm key={connectionId} connectionId={connectionId} completed={completed}/>;
}
function ContactForm({connectionId,completed}:{connectionId:string;completed?:boolean}){
 const online=useOnline();
 const [result,setResult]=useState<Result|null>(null);
 const [draft,setDraft]=useState<Contacts>(empty);
 const [editing,setEditing]=useState(false);
 const [agreed,setAgreed]=useState(false);
 const [revision,setRevision]=useState(0),[checking,setChecking]=useState(true);
 const [busy,setBusy]=useState(false),[error,setError]=useState("");
 const refresh=()=>{
  setResult(current=>current?{...current,peer:null}:current);
  setRevision(value=>value+1);
 };
 useEffect(()=>{
  let active=true;
  const onFocus=()=>refresh();
  window.addEventListener("focus",onFocus);
  const done=()=>{active=false;window.removeEventListener("focus",onFocus);};
  if(!online){setResult(null);setChecking(false);return done;}
  setChecking(true);setError("");
  void readAccountJson<Result>(endpoint+"?introductionId="+encodeURIComponent(connectionId),{cache:"no-store"})
   .then(value=>{if(active)setResult(value);})
   .catch(error=>{
    if(!active)return;
    setResult(null);
    if(!(error instanceof ExperienceError&&[401,403,404].includes(error.status)))setError(errorText(error));
   }).finally(()=>{if(active)setChecking(false);});
  return done;
 },[connectionId,online,revision,completed]);

 function openEditor(){
  setDraft({...empty(),...result?.own});
  setAgreed(false);setEditing(true);
 }
 async function save(share:boolean,event?:FormEvent<HTMLFormElement>){
  event?.preventDefault();
  if(!online||busy||checking||!result?.available||(share&&!agreed))return;
  setResult(current=>current?{...current,peer:null}:current);
  setBusy(true);setError("");
  try{
   await readAccountJson<{shared:boolean}>(endpoint,{
    method:"POST",headers:{"content-type":"application/json"},
    body:JSON.stringify({introductionId:connectionId,share,...(share?{contacts:draft}:{})}),
   });
   setEditing(false);setAgreed(false);setDraft(empty());
   if(!share)setResult(current=>current?{...current,own:null,peer:null}:current);
   refresh();
  }catch(error){setError(errorText(error));}
  finally{setBusy(false);}
 }
 if(!online)return null;
 if(!result?.available)return error?<p role="alert">{error} <button type="button" onClick={refresh}>Try contact sharing again</button></p>:null;

 const peer=checking||busy?null:result.peer;
 const update=(key:keyof Contacts,value:string)=>setDraft(current=>({...current,[key]:value}));
 return <section className="website-contact-consent" aria-label="Private contact sharing">
  <h3>Exchange contact details</h3>
  <p>Pick what to share with this person. You’ll see each other’s details only after the connection is confirmed and you both choose to share.</p>
  {result.own&&<p role="status">{peer?"Contact sharing is open for this connection.":result.state==="pending_payment"?"Your choice is saved. Contact details stay private until the connection is confirmed.":"Your choice is saved. Check again after the other person chooses to share."}</p>}
  {peer&&<ul>
   {peer.telegram&&<li>Telegram: <a href={"https://t.me/"+encodeURIComponent(peer.telegram)} target="_blank" rel="noreferrer">@{peer.telegram}</a></li>}
   {peer.whatsapp&&<li>WhatsApp: <a href={"https://wa.me/"+encodeURIComponent(peer.whatsapp.slice(1))} target="_blank" rel="noreferrer">{peer.whatsapp}</a></li>}
   {peer.snapchat&&<li>Snapchat: <a href={"https://www.snapchat.com/add/"+encodeURIComponent(peer.snapchat)} target="_blank" rel="noreferrer">@{peer.snapchat}</a></li>}
  </ul>}
  {editing?<form className="member-form" onSubmit={event=>void save(true,event)} autoComplete="off">
   <label>Telegram username <input type="text" autoCapitalize="none" spellCheck={false} maxLength={33} placeholder="@username" value={draft.telegram} onChange={event=>update("telegram",event.target.value)}/></label>
   <label>WhatsApp number <input type="tel" maxLength={30} placeholder="Include the country code" value={draft.whatsapp} onChange={event=>update("whatsapp",event.target.value)}/></label>
   <label>Snapchat username <input type="text" autoCapitalize="none" spellCheck={false} maxLength={16} placeholder="@username" value={draft.snapchat} onChange={event=>update("snapchat",event.target.value)}/></label>
   <label><input type="checkbox" required checked={agreed} onChange={event=>setAgreed(event.target.checked)}/> Share these details with this person once we’ve both opted in and the connection is confirmed.</label>
   <div>
    <button className="member-secondary" type="submit" disabled={!agreed||checking||busy||!Object.values(draft).some(value=>value.trim())}>{busy?"Saving…":"Save sharing choice"}</button>{" "}
    <button type="button" disabled={busy} onClick={()=>{setEditing(false);setAgreed(false);setDraft(empty());}}>Cancel</button>
   </div>
  </form>:<div>
   <button className="member-secondary" type="button" disabled={busy||checking} onClick={openEditor}>{result.own?"Edit sharing choice":"Choose what to share"}</button>{" "}
   {result.own&&<>
    <button type="button" disabled={busy||checking} onClick={()=>void save(false)}>{busy?"Saving…":"Stop sharing"}</button>{" "}
    {!peer&&<button type="button" disabled={busy||checking} onClick={refresh}>Check for shared contacts</button>}
   </>}
  </div>}
  {result.own&&<p>Stopping sharing hides your details here. It can’t remove anything the other person has already copied.</p>}
  {error&&<p role="alert">{error}</p>}
 </section>;
}
