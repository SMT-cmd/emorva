import {useEffect,useState} from "react";
import {Notice,readAccountJson,useOnline} from "./ExperienceState";

const groups=[["all","All members"],["female","Women"],["male","Men"],["nonbinary","Nonbinary"],["undeclared","Not specified"]] as const;
type Gender=typeof groups[number][0];
type Row={name:string;gender:Exclude<Gender,"all">;status:string;registeredAt:string;ageStatus:string;telegramLinked:number};
type Directory={total:number;page:number;totals:Record<Exclude<Gender,"all">,number>;members:Row[]};
const count=new Intl.NumberFormat("en-NG");
const ageLabel:Record<string,string>={passed:"Age verified",pending:"Age check pending",failed:"Age check unsuccessful",unverified:"Age not verified"};
const statuses:Record<string,string>={pending:"Onboarding",active:"Active",suspended:"Suspended"};
export default function FounderMemberDirectory(){
 const [gender,setGender]=useState<Gender>("all"),[page,setPage]=useState(0),[retry,setRetry]=useState(0);
 const [data,setData]=useState<Directory|null>(null),[error,setError]=useState("");
 const online=useOnline();
 useEffect(()=>{
  const controller=new AbortController();setData(null);setError("");
  void readAccountJson<Directory>("/api/founder-workspace?"+new URLSearchParams({memberPage:String(page),gender}),{cache:"no-store",signal:controller.signal})
   .then(result=>{if(!controller.signal.aborted)setData(result);})
   .catch(e=>{if(!controller.signal.aborted)setError(e instanceof Error?e.message:"Could not load members.");});
  return ()=>controller.abort();
 },[gender,page,retry]);
 const label=(g:Gender)=>groups.find(([key])=>key===g)?.[1]??"Not specified";
 const totals=data?.totals;
 return <section id="founder-members" className="task-surface" tabIndex={-1} aria-label="Member directory">
  <h2>Member directory</h2><p className="member-note">Registration and onboarding status. Private to the Founder; this is not matchmaking discovery.</p>
  <div className="member-form"><label>Category<select value={gender} onChange={e=>{setGender(e.target.value as Gender);setPage(0);}}>{groups.map(([g,l])=><option value={g} key={g}>{l}{totals?" ("+count.format(g==="all"?Object.values(totals).reduce((a,b)=>a+b,0):totals[g])+")":""}</option>)}</select></label></div>
  {error?<Notice kind="error" title={error} onRetry={()=>setRetry(r=>r+1)} disabled={!online}/>:!data?<p role="status">Loading members…</p>:<>
   <p role="status">{count.format(data.total)} {data.total===1?"member":"members"}</p>
   {data.members.length===0?<Notice kind="missing" title="No members in this category yet."/>:<div className="founder-records">{data.members.map((m,i)=><article className="desk-entry founder-record" key={i}><div><strong>{m.name}</strong><small>{label(m.gender)} · {statuses[m.status]??"Unavailable"}</small><small>{ageLabel[m.ageStatus]??"Age status unavailable"} · {m.telegramLinked?"Telegram linked":"Telegram not linked"}</small></div></article>)}</div>}
   {data.total>20&&<nav className="founder-pager" aria-label="Member pages"><button type="button" className="founder-light-action" disabled={data.page===0} onClick={()=>setPage(data.page-1)}>Previous</button><span>Page {data.page+1} of {Math.ceil(data.total/20)}</span><button type="button" className="founder-light-action" disabled={(data.page+1)*20>=data.total} onClick={()=>setPage(data.page+1)}>Next</button></nav>}
  </>}
 </section>;
}
