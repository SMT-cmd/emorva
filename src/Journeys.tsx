import {DirectorySharing} from "./ReviewInbox";
import {useEffect,useState} from "react";
import AgeAssurance from "./AgeAssurance";
import "./journeys.css";
const labels:Record<string,string>={passed:"Age verified",retry:"New age photos requested",published:"Crown entry published",declined:"Crown entry declined",reminder:"Registration still incomplete"};
type Progress={replacementRequested?:boolean;destination?:string;purpose?:string;updates?:boolean;notices?:{kind:string;created:number}[]};
export async function progress(data?:object,init=""):Promise<Progress>{
 const res=await fetch("/api/signup-progress",{cache:"no-store",headers:{"Content-Type":"application/json",...(init?{Authorization:"tma "+init}:{})},...(data?{method:"POST",body:JSON.stringify(data)}:{}),signal:AbortSignal.timeout(7000)});
 const out=await res.json() as Progress & {error?:string};
 if(!res.ok)throw Error(out.error||"Couldn’t load account progress.");
 return out;
}
export function Updates({init="",home=false}:{init?:string;home?:boolean}){
 const [p,set]=useState<Progress>(),[error,fail]=useState(false);
 useEffect(()=>{let live=true;progress(undefined,init).then(r=>{if(live)set(r)}).catch(()=>{});return()=>{live=false}},[init]);
 if(!p)return null;
 const crown=p.destination?.startsWith("/crown");
 if(home&&!crown&&!p.notices?.length&&!p.replacementRequested)return null;
 return <section className="journey-box" aria-label="Account updates">
 {p.replacementRequested&&<div><b>New Crown portrait requested</b><p>Use the same account to replace your portrait.</p><a className="member-primary" href="/crown#replace-portrait">Replace my portrait</a></div>}
 {crown&&home&&!p.replacementRequested&&<a className="member-primary" href={p.destination}>{p.purpose==="vote"?"Continue voting":"Continue Crown entry"}</a>}
 {p.notices?.slice(0,home?1:3).map(n=><p key={n.kind+n.created}><b>{labels[n.kind]}</b> · {new Date(n.created*1000).toLocaleDateString("en-GB")}</p>)}
 {!home&&<><DirectorySharing/>{p.updates?<button type="button" className="member-secondary" onClick={()=>progress({unsubscribe:true},init).then(set).catch(()=>fail(true))}>Turn off setup reminders</button>:<p>Setup reminders are off. Review results go to your verified sign-in email when available.</p>}{error&&<p role="alert">Couldn’t update. Try again.</p>}</>}
 </section>
}
export function CrownAge({age,onDone,role}:{age:number;onDone:()=>Promise<boolean>;role:string}){
 const [value,set]=useState(""),[error,fail]=useState(""),[busy,wait]=useState(false);
 return <section className="journey-box">
 <h3>{role==="vote"?"Confirm your age to vote":"Finish your private age check"}</h3>
 <p>One adult check works across Emorva. Complete this check before submitting your Crown portrait. No dating profile or Telegram account required.</p>
 {age?<AgeAssurance init="" age={age} linked={false} onVerified={onDone} onSubmitted={()=>void onDone()} onContinue={()=>{void onDone();}}/>:<form onSubmit={async e=>{e.preventDefault();wait(true);try{await progress({age:Number(value)});await onDone()}catch(err){fail(err instanceof Error?err.message:"Try again.")}finally{wait(false)}}}>
 <label>Age in years<input type="number" required min={18} max={99} inputMode="numeric" value={value} onChange={e=>set(e.target.value)}/></label><button disabled={busy}>{busy?"Saving…":"Continue"}</button>{error&&<p role="alert">{error}</p>}</form>}
 <div className="journey-links"><a href="/crown#leaderboard" onClick={e=>{e.preventDefault();location.assign("/crown#leaderboard")}}>View contestants</a><a href="/app?view=profile&section=support">Get help</a></div>
 </section>
}
type Person={code:string;name:string;hasProfile:boolean;age:string;review?:string;crown?:string;payment?:string;agent?:string;purpose?:string;joined:string;linked:number;reminded?:number};
type Report={members:Person[];agents:{name:string;signups:number;payout:number}[];delivered:number};
export function ProgressTracker(){
 const [report,set]=useState<Report>(),[error,fail]=useState(""),[filter,choose]=useState("All"),[search,find]=useState(""),[page,show]=useState(0);
 async function refresh(){fail("");try{const r=await fetch("/api/signup-progress?founder=1",{cache:"no-store"});if(!r.ok)throw Error();set(await r.json());show(0)}catch{fail("Couldn’t load registration progress. Refresh to retry.")}}
 const people=report?.members||[];
 const filters:Record<string,(m:Person)=>boolean>={"All":()=>true,"Profile missing":m=>!m.hasProfile&&!m.crown&&(!m.purpose||m.purpose==="match"),"Age needed":m=>m.age!=="passed"&&m.review!=="pending","In review":m=>m.review==="pending","Incomplete Crown":m=>["Started","Incomplete 24h+"].includes(m.crown||""),"Payment issues":m=>!!m.payment};
 const visible=people.filter(filters[filter]).filter(m=>(m.name+" "+m.code+" "+(m.agent||"")).toLowerCase().includes(search.toLowerCase()));
 return <details className="journey-box progress-report" onToggle={e=>{if(e.currentTarget.open&&!report)void refresh()}}>
 <summary>Registration progress</summary>
 <div className="journey-links"><a href="/crown?manage=1">Review Crown</a><a href="#founder-agents">Agent payouts</a><button onClick={()=>void refresh()}>Refresh</button></div>
 {error&&<p role="alert">{error}</p>}
 {report&&<>
 <div className="progress-tabs">{Object.entries(filters).map(([k,f])=><button key={k} aria-pressed={filter===k} onClick={()=>{choose(k);show(0)}}>{k} · {people.filter(f).length}</button>)}</div>
 <input placeholder="Search by member or agent" aria-label="Search registrations" value={search} onChange={e=>{find(e.target.value);show(0)}}/>
 <p>Latest 500 accounts · {report.delivered} emails accepted. Payment issues include unconfirmed checkouts.</p>
 {visible.slice(page*10,page*10+10).map(m=><article key={m.code}><b>{m.name}</b> · {m.joined.slice(0,10)}
 <p>{m.purpose==="vote"?"Voter":m.crown?"Crown · "+m.crown:m.hasProfile?"Profile saved":"No profile"} · {m.age==="passed"?"Age verified":m.review==="pending"?"Awaiting age review":m.review==="retry"?"New photos requested":"Age not verified"}{m.payment?" · Payment: "+m.payment:""}{m.agent?" · "+m.agent:""}{m.reminded?" · Reminder scheduled":""}</p></article>)}
 {!visible.length&&<p>No registrations match.</p>}
 <div className="journey-links">{page>0&&<button onClick={()=>show(page-1)}>Previous</button>}{(page+1)*10<visible.length&&<button onClick={()=>show(page+1)}>Next</button>}</div>
 <h3>Agent registrations</h3>{report.agents.map((a,i)=><p key={i}>{a.name} · {a.signups} signups · {a.payout?"Payout ready":"Payout setup needed"}</p>)}</>}
 </details>
}
