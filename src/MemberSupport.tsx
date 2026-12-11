import {useEffect,useState} from "react";
import {Notice,ExperienceError,readAccountJson,useOnline} from "./ExperienceState";

const topics={account_help:"Account or sign-in help",safety_help:"Safety concern",privacy_access:"Request a copy of my data",privacy_correction:"Correct my data",privacy_deletion:"Request account deletion"};
type Kind=keyof typeof topics;
type Item={id:string;kind:Kind;state:"open"|"closed";createdAt:string;memberId?:string};

export function MemberSupport({init=""}:{init?:string}){
 const online=useOnline();
 const [view,setView]=useState<{enabled:boolean;items:Item[]}|null>(null);
 const [status,setStatus]=useState(""),[busy,setBusy]=useState(false),[topic,setTopic]=useState("");
 const headers:Record<string,string>=init?{authorization:"tma "+init}:{};
 async function reload(){
  setStatus("");
  try{setView(await readAccountJson("/api/member-support",{headers}));}
  catch{setStatus("Couldn’t load your support requests.");}
 }
 useEffect(()=>{if(online)void reload();},[init,online]);
 if(!view?.enabled&&!status)return null;
 async function send(){
  if(!topic||busy||!online)return;
  setBusy(true);setStatus("");
  try{
   const {item}=await readAccountJson<{item:Item}>("/api/member-support",{method:"POST",headers:{...headers,"content-type":"application/json"},body:JSON.stringify({kind:topic})});
   setView(old=>({enabled:true,items:[item,...(old?.items||[]).filter(row=>row.id!==item.id)]}));
   setTopic("");setStatus("Request received. Its status will appear here.");
  }catch{setStatus("Couldn’t confirm your request. Refresh to check before sending again.");}
  finally{setBusy(false);}
 }
 return <details className="member-details"><summary>Help and privacy requests</summary><div className="member-details-body">
  {status&&<p role="status">{status}</p>}
  {!view?.enabled?<button type="button" className="member-secondary" disabled={!online} onClick={()=>void reload()}>Try again</button>:<>
  <p>Choose a topic. Don’t send passwords, identity documents or payment details. A deletion request is not an immediate deletion.</p>
  <form className="member-form" onSubmit={event=>{event.preventDefault();void send();}}>
   <label>What do you need help with?<select required value={topic} onChange={e=>setTopic(e.target.value)}><option value="">Choose a topic</option>{Object.entries(topics).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
   <button className="member-primary" disabled={busy||!online} type="submit">{busy?"Sending…":"Send request"}</button>
  </form>
  {view.items.length>0&&<ul>{view.items.map(item=><li key={item.id}>{topics[item.kind]} · {item.state==="open"?"Open":"Closed"} <small>({item.id.slice(0,8)})</small></li>)}</ul>}
  </>}
 </div></details>;
}

export function SupportQueue(){
 const online=useOnline();
 const [items,setItems]=useState<Item[]|null>(null),[status,setStatus]=useState(""),[busy,setBusy]=useState(false);
 async function reload(){
  setStatus("");
  try{setItems((await readAccountJson<{items:Item[]}>("/api/support-review")).items);}
  catch(error){if(!(error instanceof ExperienceError&&error.status===404))setStatus("Couldn’t load the support queue.");}
 }
 useEffect(()=>{if(online)void reload();},[online]);
 if(!items&&!status)return null;
 async function close(id:string){
  if(busy||!online)return;
  setBusy(true);setStatus("");
  try{
   await readAccountJson("/api/support-review",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({id,handled:true})});
   setItems(old=>old?.filter(item=>item.id!==id)||[]);setStatus("Request closed and recorded.");
  }catch{setStatus("Closure could not be confirmed. Refresh the queue.");}finally{setBusy(false);}
 }
 return <section className="desk-panel" aria-label="Help and privacy queue"><h2>Help and privacy requests</h2>
 <p>Resolve requests through the approved support process before closing. Closing here does not delete an account or send a message.</p>
 <p role="status">{status}</p><button type="button" className="desk-primary" disabled={busy||!online} onClick={()=>void reload()}>Refresh queue</button>
 {items?.length===0&&<Notice kind="empty" title="No open requests"/>}
 {items?.map(item=><article className="desk-entry" key={item.id}><div><strong>{topics[item.kind]}</strong><small>Member reference: {item.memberId}</small><small>Request: {item.id}</small></div><form onSubmit={event=>{event.preventDefault();void close(item.id);}}><label><input type="checkbox" required/> I handled this request and notified the member.</label> <button className="desk-primary" type="submit" disabled={busy||!online}>Close request</button></form></article>)}
 </section>;
}
