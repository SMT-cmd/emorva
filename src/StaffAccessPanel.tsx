import {useEffect,useState} from "react";
import {ExperienceError,readAccountJson,useOnline,Notice} from "./ExperienceState";
const titles={trust_safety:"Trust & Safety",finance:"Finance"};
type Role=keyof typeof titles;
type Grant={memberId:string;role:Role;revokedAt:number|null};
const endpoint="/api/founder-operations";
export default function StaffAccessPanel(){
 const online=useOnline();
 const [items,setItems]=useState<Grant[]|null>(null),[memberId,setMemberId]=useState(""),[role,setRole]=useState<Role>("trust_safety"),[note,setNote]=useState(""),[busy,setBusy]=useState(false),[confirm,setConfirm]=useState<Grant|null>(null);
 const [page,setPage]=useState(0), perPage=5;
 const lastPage=Math.max(0,Math.ceil((items?.length||0)/perPage)-1),shownPage=Math.min(page,lastPage);
 const refresh=async()=>{try{setItems((await readAccountJson<{items:Grant[]}>(endpoint)).items);}
  catch(error){if(!(error instanceof ExperienceError&&error.status===404))setNote("Couldn’t load staff access.");}};
 useEffect(()=>{void refresh();},[]);
 async function act(action:"grant"|"revoke",id:string,r:Role){
  if(busy||!online)return;
  setBusy(true);setNote("");
  try{
   await readAccountJson(endpoint,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action,memberId:id,role:r})});
   setConfirm(null);setMemberId("");await refresh();setNote(action==="grant"?"Staff access granted.":"Staff access revoked.");
  }catch(e){setNote(e instanceof Error?e.message:"The change could not be confirmed.");}
  finally{setBusy(false);}
 }
 if(!items&&!note)return null;
 return <section className="desk-panel" aria-label="Staff access">
  <h2>Staff access</h2><p>Assign a verified staff account to run routine moderation or finance work. This does not change who approves a connection.</p>
  {note&&<p role="status">{note}</p>}
  {!items?<Notice kind="error" title="Staff access unavailable" onRetry={()=>void refresh()} disabled={!online}/>:<>
  <form onSubmit={e=>{e.preventDefault();void act("grant",memberId.trim(),role);}}>
   <label>Staff account reference <input required value={memberId} maxLength={120} onChange={e=>setMemberId(e.target.value)}/></label>
   <label>Staff role <select value={role} onChange={e=>setRole(e.target.value as Role)}><option value="trust_safety">Trust &amp; Safety</option><option value="finance">Finance</option></select></label>
   <button className="desk-primary" disabled={!online||busy}>Grant access</button>
  </form>
  <h3>Assigned roles</h3>
  {items.length===0&&<p>No staff roles assigned.</p>}
  {items.slice(shownPage*perPage,(shownPage+1)*perPage).map(row=><article className="desk-entry" key={row.memberId+":"+row.role}><div><strong>{titles[row.role]}</strong><code>{row.memberId}</code><small>{row.revokedAt?"Revoked":"Active"}</small></div>
  {!row.revokedAt&&(confirm?.memberId===row.memberId&&confirm?.role===row.role?
   <div className="desk-actions"><button type="button" disabled={!online||busy} onClick={()=>void act("revoke",row.memberId,row.role)}>Confirm revoke</button><button type="button" onClick={()=>setConfirm(null)}>Cancel</button></div>:
   <button type="button" disabled={!online||busy} onClick={()=>setConfirm(row)}>Revoke access</button>)}</article>)}
  {lastPage>0&&<nav className="founder-pager" aria-label="Staff role pages">
   <button type="button" className="founder-light-action" disabled={shownPage===0} onClick={()=>setPage(shownPage-1)}>Previous</button>
   <span role="status">Page {shownPage+1} of {lastPage+1}</span>
   <button type="button" className="founder-light-action" disabled={shownPage>=lastPage} onClick={()=>setPage(shownPage+1)}>Next</button>
  </nav>}</>}
 </section>;
}
