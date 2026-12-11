import {useEffect,useState} from "react";
import {Notice,ExperienceError,readAccountJson,useOnline} from "./ExperienceState";
import {outcomesFor,supportOutcomes,supportTopics as topics,type SupportKind,type SupportOutcome} from "../shared/support-outcomes";

type Item={id:string;kind:SupportKind;state:"open"|"closed";createdAt:string;closedAt?:string|null;outcome?:SupportOutcome|null;memberId?:string};

export function MemberSupport({init=""}:{init?:string}){
 return <MemberSupportForSession key={init} init={init}/>;
}

function MemberSupportForSession({init}:{init:string}){
 const online=useOnline();
 const [view,setView]=useState<{enabled:boolean;intakeOpen?:boolean;items:Item[]}|null>(null);
 const [status,setStatus]=useState(""),[busy,setBusy]=useState(false),[refreshing,setRefreshing]=useState(false),[topic,setTopic]=useState("");
 const headers:Record<string,string>=init?{authorization:"tma "+init}:{};
 async function reload(){
  setStatus("");setRefreshing(true);
  try{setView(await readAccountJson("/api/member-support",{headers}));}
  catch{setStatus("Couldn’t load your support requests.");}
  finally{setRefreshing(false);}
 }
 useEffect(()=>{if(online)void reload();},[init,online]);
 if(!view?.enabled&&!status)return null;
 async function send(){
  if(!view?.intakeOpen||!topic||busy||refreshing||!online)return;
  setBusy(true);setStatus("");
  try{
   const {item}=await readAccountJson<{item:Item}>("/api/member-support",{method:"POST",headers:{...headers,"content-type":"application/json"},body:JSON.stringify({kind:topic})});
   setView(old=>({enabled:true,intakeOpen:old?.intakeOpen,items:[item,...(old?.items||[]).filter(row=>row.id!==item.id)]}));
   setTopic("");setStatus("Request received. Its status will appear here.");
  }catch{setStatus("Couldn’t confirm your request. Refresh to check before sending again.");}
  finally{setBusy(false);}
 }
 return <details className="member-details"><summary>Help and privacy requests</summary><div className="member-details-body">
  {status&&<p role="status">{status}</p>}
  {!view?.enabled?<button type="button" className="member-secondary" disabled={!online} onClick={()=>void reload()}>Try again</button>:<>
  <p>Choose a topic. Don’t send passwords, identity documents or payment details. A deletion request is not an immediate deletion.</p>
  {view.intakeOpen?<form className="member-form" onSubmit={event=>{event.preventDefault();void send();}}>
   <label>What do you need help with?<select required value={topic} onChange={e=>setTopic(e.target.value)}><option value="">Choose a topic</option>{Object.entries(topics).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
   <button className="member-primary" disabled={busy||refreshing||!online} type="submit">{busy?"Sending…":"Send request"}</button>
  </form>:<Notice kind="empty" title="New support requests are temporarily unavailable."/>}
  <button type="button" className="member-secondary" disabled={busy||refreshing||!online} onClick={()=>void reload()}>{refreshing?"Refreshing…":"Refresh requests"}</button>
  {view.items.length>0&&<ul aria-label="Your requests">{view.items.map(item=><li key={item.id}>
   {topics[item.kind]} · {item.state==="open"?"Open":"Closed"} <small>({item.id.slice(0,8)})</small>
   {item.state==="closed"&&<p>{item.outcome&&Object.hasOwn(supportOutcomes,item.outcome)?supportOutcomes[item.outcome].description:
    item.kind==="privacy_deletion"?"No detailed outcome was recorded. Closing this ticket did not delete your account or data.":"No detailed outcome was recorded."}</p>}
  </li>)}</ul>}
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
 async function close(id:string,outcome:string){
  if(busy||!online||!outcome)return;
  setBusy(true);setStatus("");
  try{
   await readAccountJson("/api/support-review",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({id,handled:true,outcome})});
   setItems(old=>old?.filter(item=>item.id!==id)||[]);setStatus("Request closed. The member can see the outcome in their account.");
  }catch{setStatus("Closure could not be confirmed. Refresh the queue.");}finally{setBusy(false);}
 }
 return <section className="desk-panel" aria-label="Help and privacy queue"><h2>Help and privacy requests</h2>
 <p>Choose the outcome that will appear in the member’s account. Follow the approved support process before closing. Closing here does not delete an account or send an email.</p>
 <p role="status">{status}</p><button type="button" className="desk-primary" disabled={busy||!online} onClick={()=>void reload()}>Refresh queue</button>
 {items?.length===0&&<Notice kind="empty" title="No open requests"/>}
 {items?.map(item=><article className="desk-entry" key={item.id}><div><strong>{topics[item.kind]}</strong><small>Member reference: {item.memberId}</small><small>Request: {item.id}</small></div><form onSubmit={event=>{event.preventDefault();const data=new FormData(event.currentTarget);if(data.has("handled"))void close(item.id,String(data.get("outcome")||""));}}>
  <label>Outcome shown to the member<select required name="outcome" defaultValue=""><option value="" disabled>Select an outcome</option>{outcomesFor(item.kind).map(outcome=><option key={outcome} value={outcome}>{supportOutcomes[outcome].label}</option>)}</select></label>
  <label><input type="checkbox" name="handled" required/> I followed the approved support process and checked this outcome.</label>
  <button className="desk-primary" type="submit" disabled={busy||!online}>Close request</button>
  </form></article>)}
 </section>;
}
