import {useEffect,useState} from "react";
import {Notice,ExperienceError,readAccountJson,useOnline} from "./ExperienceState";
type Item={id:string;subject:string;kind:string;createdAt:string};
const names:Record<string,string>={unwanted_contact:"Unwanted contact",misleading_profile:"Misleading profile",unsafe_behavior:"Unsafe behavior",other:"Other"};
export default function SafetyReportsPanel(){
 const online=useOnline();
 const [items,setItems]=useState<Item[]|null>(null),[feedback,setFeedback]=useState(""),[busy,setBusy]=useState(false);
 async function refresh(){
  try{const list=await readAccountJson<{items:Item[]}>("/api/report-review");setItems(list.items);}
  catch(e){if(!(e instanceof ExperienceError&&e.status===404))setFeedback("The report queue is temporarily unavailable.");}
 }
 useEffect(()=>{void refresh();},[]);
 if(!items&&!feedback)return null;
 async function close(id:string,outcome:string){
  if(!online||busy||!outcome)return;
  setBusy(true);setFeedback("");
  try{const out=await readAccountJson<{closed:boolean}>("/api/report-review",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({id,outcome})});
   if(!out.closed)throw new Error();
   setItems(old=>old?.filter(x=>x.id!==id)||[]);setFeedback("Report closed and recorded.");
  }catch{setFeedback("Report closure could not be confirmed. Refresh before trying again.");}
  finally{setBusy(false);}
 }
 return <section className="desk-panel" aria-label="Safety reports">
 <h2>Safety reports</h2><p role="status">{feedback}</p>
 {!items&&<Notice kind="error" title="Reports unavailable" onRetry={()=>void refresh()} disabled={!online}/>}
 {items?.length===0&&<Notice kind="empty" title="No open safety reports"/>}
 {items?.map(row=><article className="desk-entry" key={row.id}>
  <div><strong>{names[row.kind]||"Safety report"}</strong><small>Member reference: {row.subject}</small><small>{row.createdAt} UTC</small></div>
  <form onSubmit={event=>{event.preventDefault();void close(row.id,String(new FormData(event.currentTarget).get("outcome")||""));}}>
   <label>Outcome<select name="outcome" required defaultValue=""><option value="">Select an outcome</option><option value="reviewed_no_action">Reviewed, no action needed</option><option value="handled_separately">Handled separately</option></select></label>
   <button type="submit" className="desk-primary" disabled={!online||busy}>Close report</button>
  </form>
 </article>)}
 </section>;
}
