import {useEffect,useState} from "react";
type Consent={eligible:boolean;shared:boolean;stored:boolean;agentName:string|null;label:string|null};
type Roster={verifiedSignupTotal:number;counts:{total:number;male:number;female:number;nonbinary:number;notShared:number};members:{id:string;label:string;gender:string}[];page:number;pageSize:number};
const genderLabel:Record<string,string>={female:"Women",male:"Men",nonbinary:"Nonbinary",not_shared:"Not shared"};
async function api<T>(query="",data?:object):Promise<T|null>{
 const response=await fetch("/api/agent-roster"+query,{cache:"no-store",credentials:"same-origin",...(data?{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(data)}:{})});
 if(response.status===404||response.status===403)return null;
 const result=await response.json() as T & {error?:string};
 if(!response.ok)throw new Error(result.error||"Roster unavailable.");
 return result as T;
}
export function AgentRosterConsent(){
 const [status,setStatus]=useState<Consent|null>(null),[label,setLabel]=useState(""),[consent,setConsent]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState("");
 useEffect(()=>{let live=true;void api<Consent>().then(v=>{if(live)setStatus(v);}).catch(()=>{});return()=>{live=false;};},[]);
 async function save(action:"share"|"withdraw"){
  if(busy)return;
  setBusy(true);setNotice("");
  try{
   const response=await api<Consent>("",action==="share"?{action,label,consent}:{action});
   if(!response||response.shared!==(action==="share"))throw new Error("Could not confirm your choice.");
   setStatus(await api<Consent>());setLabel("");setConsent(false);
   setNotice(action==="share"?"Your roster sharing preference was saved.":"Your roster sharing preference was removed.");
  }catch(error){setNotice(error instanceof Error?error.message:"Could not confirm your choice. Try again.");}
  finally{setBusy(false);}
 }
 if(!status||(!status.eligible&&!status.stored&&!notice))return null;
 return <section className="task-fields" aria-busy={busy}><h3>Agent roster privacy</h3>
 {status.shared||status.stored?<><p>{status.shared?<>Your chosen display name, <strong>{status.label}</strong>, and selected gender are shared with {status.agentName} for their member roster.</>:"You have a saved roster sharing preference that is not currently visible."} You can withdraw at any time without affecting your account or connection payments.</p><button className="member-secondary" type="button" disabled={busy} onClick={()=>void save("withdraw")}>Stop roster sharing</button></>:status.eligible?<form onSubmit={e=>{e.preventDefault();void save("share");}}>
  <p>Optional: let your original signup agent, <strong>{status.agentName}</strong>, see a display name you choose and your self-selected gender in their private member list. Your contact details, media and account ID are not shared. This is not required to use Emorva.</p>
  <label>Roster display name<input autoComplete="off" required maxLength={50} value={label} onChange={e=>setLabel(e.target.value)} placeholder="Choose a name"/></label>
  <label><input type="checkbox" checked={consent} required onChange={e=>setConsent(e.target.checked)}/>I agree to share my roster name and selected gender with this agent.</label>
  <button className="member-secondary" disabled={busy||!consent||label.trim().length<2} type="submit">Share with my agent</button>
 </form>:null}
 {notice&&<p role="status">{notice}</p>}
 </section>;
}
export default function AgentRoster(){
 const [roster,setRoster]=useState<Roster|null>(null),[page,setPage]=useState(0),[refresh,setRefresh]=useState(0),[loading,setLoading]=useState(true),[error,setError]=useState("");
 useEffect(()=>{let live=true;setLoading(true);setRoster(null);setError("");void api<Roster>("?view=agent&page="+page).then(v=>{if(live)setRoster(v);}).catch(e=>{if(live)setError(e instanceof Error?e.message:"Roster unavailable.");}).finally(()=>{if(live)setLoading(false);});return()=>{live=false;};},[page,refresh]);
 if(!roster&&!error)return null;
 const counts=roster?.counts;
 return <section className="task-fields" aria-busy={loading}><h3>Your referred members</h3><p>Verified email signup referrals who agreed to private referral measurement are counted separately. Only members who also opted into roster sharing appear by name or gender.</p>
 {error&&<p role="alert">{error}</p>}
 {counts&&<><p><strong>{roster.verifiedSignupTotal}</strong> verified signup referrals with measurement consent.</p><dl className="application-summary"><div><dt>Roster opt-ins</dt><dd>{counts.total}</dd></div><div><dt>Women</dt><dd>{counts.female}</dd></div><div><dt>Men</dt><dd>{counts.male}</dd></div><div><dt>Nonbinary</dt><dd>{counts.nonbinary}</dd></div><div><dt>Gender not shared</dt><dd>{counts.notShared}</dd></div></dl>
 {!roster.members.length?<p>No shared members on this page.</p>:<div className="founder-records">{roster.members.map(m=><article className="desk-entry" key={m.id}><strong>{m.label}</strong><small>{genderLabel[m.gender]||"Not shared"}</small></article>)}</div>}
 <div className="application-actions"><button type="button" className="founder-light-action" disabled={page===0||loading} onClick={()=>setPage(p=>p-1)}>Previous</button><button type="button" className="founder-light-action" disabled={(page+1)*roster.pageSize>=counts.total||loading} onClick={()=>setPage(p=>p+1)}>Next</button></div></>}
 <button type="button" className="founder-light-action" disabled={loading} onClick={()=>setRefresh(n=>n+1)}>Refresh member roster</button></section>;
}
