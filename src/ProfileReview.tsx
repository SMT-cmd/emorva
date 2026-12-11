import {useEffect,useRef,useState,type FormEvent} from "react";
import {ExperienceError,Notice,readAccountJson,useOnline} from "./ExperienceState";
import "./profile-review.css";

type Review={id:string;state:string;createdAt:number;expiresAt:number;name?:string};
type Agent={id:string;name:string;qualified?:number;permitted?:number};
type Data={enabled:boolean;ready?:boolean;review?:Review|null;agent?:Agent|null;declared?:boolean;items?:Review[];agents?:Agent[];counts?:{state:string;total:number}[]};
const endpoint="/api/profile-review";
const auth=(init=""):Record<string,string>=>init?{authorization:"tma "+init}:{};
const status:Record<string,string>={pending:"Awaiting your agent",approved:"Profile photos reviewed",retake:"New photographs requested",rejected:"Profile review declined",escalated:"Needs additional evidence",withdrawn:"Withdrawn",expired:"Review expired"};
const api=(mode:string,opts:RequestInit={},init="")=>readAccountJson<Data>(endpoint+"?mode="+mode,{...opts,headers:{...auth(init),...opts.headers},cache:"no-store"},opts.method==="POST"?90000:12000);
function useReview(mode:string,init=""){
 const [data,setData]=useState<Data>(),[error,setError]=useState(""),[loading,setLoading]=useState(true);
 const refresh=async()=>{setLoading(true);setError("");try{setData(await api(mode,{},init));}catch(e){if(e instanceof ExperienceError&&[403,404].includes(e.status))setData({enabled:false});else setError(e instanceof Error?e.message:"Review unavailable.");}finally{setLoading(false);}};
 useEffect(()=>{void refresh();},[mode,init]);
 return {data,setData,error,setError,loading,refresh};
}
export function MemberProfileReview({init=""}:{init?:string}){
 const {data,setData,error,setError,loading,refresh}=useReview("member",init);
 const [age,setAge]=useState(""),[confirmed,setConfirmed]=useState(false),[consent,setConsent]=useState(false),[files,setFiles]=useState<(File|null)[]>([null,null,null]),[busy,setBusy]=useState(false);
 const requestId=useRef<string>("");
 const online=useOnline();
 const state=data?.review?.state;
 const canSubmit=data?.ready&&data.agent&&!["pending","approved","escalated"].includes(state||"");
 async function submit(e:FormEvent){e.preventDefault();if(busy||!canSubmit||!online)return;
  if(!confirmed||!consent||!files.every(Boolean)||!Number.isInteger(Number(age))||Number(age)<18||Number(age)>99){setError("Complete the age declaration, consent and all three photographs.");return;}
  if(files.some(f=>!f||f.size>4*1024*1024||!["image/jpeg","image/png","image/webp"].includes(f.type))){setError("Use three JPEG, PNG or WebP photographs up to 4 MB each.");return;}
  setBusy(true);setError("");
  if(!requestId.current)requestId.current=crypto.randomUUID();
  const form=new FormData();form.set("requestId",requestId.current);form.set("agentId",data!.agent!.id);form.set("age",age);form.set("confirmed","true");form.set("consent","true");files.forEach(f=>form.append("photo",f!));
  try{setData(await api("member",{method:"POST",body:form},init));setFiles([null,null,null]);setAge("");setConfirmed(false);setConsent(false);requestId.current="";}
  catch(e){setError(e instanceof Error?e.message:"Submission could not be confirmed. Refresh before retrying.");}
  finally{setBusy(false);}
 }
 async function withdraw(){if(busy||!online||!data?.review)return;setBusy(true);setError("");try{setData(await api("member",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:"withdraw",id:data.review.id})},init));requestId.current="";}catch(e){setError(e instanceof Error?e.message:"Could not withdraw review.");}finally{setBusy(false);}}
 if(data&&!data.enabled)return null;
 return <section className="profile-review" aria-label="Private profile photo review">
 <h3>Profile photo review</h3><p>Have your assigned agent review three ordinary, clothed photographs of you. Only submit photos of yourself; no intimate images. This is not proof of identity or age.</p>
 {loading&&<Notice kind="loading" title="Checking your review…"/>}
 {error&&<Notice kind="error" title={error}/>}
 {data?.review&&<div className="review-status"><strong>{status[state||""]||state}</strong>{state==="pending"&&<p>Your agent can review this submission for up to 72 hours.</p>}{state==="escalated"&&<p>Additional reliable evidence is needed. Contact support for the next step.</p>}
 {["pending","approved","escalated"].includes(state||"")&&<button type="button" disabled={busy||!online} onClick={()=>void withdraw()}>Withdraw photo review</button>}</div>}
 {data&&!data.ready&&<Notice kind="locked" title="Private review is not yet available."/>}
 {data?.ready&&!data.agent&&<Notice kind="info" title="No assigned reviewer is available." detail="Your account can still be used for ordinary profile setup."/>}
 {canSubmit&&<form onSubmit={submit} aria-busy={busy}>
 <p>Assigned reviewer: <strong>{data?.agent?.name}</strong>. Your photos are private and available only for this review. They are not profile photos or messages.</p>
 <label>Age (years)<input required type="number" min="18" max="99" step="1" value={age} disabled={busy} onChange={e=>setAge(e.target.value)}/></label>
 <label className="review-check"><input required type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/> I confirm I am 18 or older.</label>
 <div className="review-capture">{["Front-facing photo","Photo from a slight angle","Photo holding up your open hand"].map((label,i)=><label key={i}>{label}<input required type="file" accept="image/jpeg,image/png,image/webp" capture="user" disabled={busy} onChange={e=>{const f=e.target.files?.[0]||null;setFiles(old=>old.map((v,j)=>i===j?f:v));}}/><small>{files[i]?"Photo selected":"Use good lighting and no filters."}</small></label>)}</div>
 <label className="review-check"><input required type="checkbox" checked={consent} disabled={busy} onChange={e=>setConsent(e.target.checked)}/> I consent to my assigned agent viewing these photos only to review my profile. I can withdraw this submission.</label>
 <button type="submit" className="member-primary" disabled={busy||!online}>{busy?"Submitting privately…":"Submit for agent review"}</button>
 </form>}
 <button type="button" className="member-secondary" disabled={busy||loading||!online} onClick={()=>void refresh()}>Refresh photo review</button>
 </section>;
}
function ReviewCase({item,ready,onDone}:{item:Review;ready:boolean;onDone:()=>void}){
 const [open,setOpen]=useState(false),[all,setAll]=useState(false),[consistent,setConsistent]=useState(false),[loaded,setLoaded]=useState<number[]>([]),[failed,setFailed]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const online=useOnline();
 const complete=loaded.length===3&&!failed;
 async function decide(action:string){if(busy||!ready||!online)return;setBusy(true);setError("");try{await api("agent",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({id:item.id,action,reviewedAll:all&&complete,consistent})});setOpen(false);onDone();}catch(e){setError(e instanceof Error?e.message:"Review decision unavailable.");}finally{setBusy(false);}}
 return <article className="review-case"><div className="review-case-header"><div><strong>{item.name||"Member"}</strong><small>Private photo review · expires {new Date(item.expiresAt*1000).toLocaleString()}</small></div><button type="button" onClick={()=>{setOpen(v=>!v);setAll(false);setConsistent(false);setLoaded([]);setFailed(false);}} aria-expanded={open}>{open?"Close review":"Review photos"}</button></div>
 {open&&<div><div className="review-photos">{[1,2,3].map(slot=><img key={slot} alt={"Submitted photograph "+slot} src={endpoint+"?mode=photo&id="+encodeURIComponent(item.id)+"&slot="+slot} onLoad={()=>setLoaded(v=>v.includes(slot)?v:[...v,slot])} onError={()=>setFailed(true)}/>)}</div>
 {failed&&<Notice kind="error" title="One or more photos could not be loaded. Close and refresh before approving."/>}
 <p>Only approve photo consistency. Do not certify age or identity from photographs. If age, consent or authenticity is uncertain, escalate.</p>
 <label className="review-check"><input type="checkbox" checked={all} onChange={e=>setAll(e.target.checked)} disabled={!complete||busy}/> I reviewed all three photographs.</label>
 <label className="review-check"><input type="checkbox" checked={consistent} onChange={e=>setConsistent(e.target.checked)} disabled={!complete||busy}/> They appear to show the same person, with no obvious authenticity concern.</label>
 {error&&<Notice kind="error" title={error}/>}
 <div className="review-actions"><button type="button" disabled={!ready||!online||busy||!complete||!all||!consistent} onClick={()=>void decide("approved")}>Approve photos</button><button type="button" disabled={!ready||!online||busy} onClick={()=>void decide("retake")}>Request retake</button><button type="button" disabled={!ready||!online||busy} onClick={()=>void decide("escalated")}>Escalate concern</button><button type="button" disabled={!ready||!online||busy} onClick={()=>void decide("rejected")}>Decline review</button></div>
 </div>}</article>;
}
export function AgentProfileReviews(){
 const {data,error,loading,refresh}=useReview("agent");
 if(data&&!data.enabled)return null;
 return <section className="profile-review" aria-label="Assigned member reviews"><h3>Assigned member reviews</h3><p>Review only your assigned members. Never download or forward their photos.</p>
 {loading&&<Notice kind="loading" title="Loading assigned reviews…"/>}{error&&<Notice kind="error" title={error}/>}
 {data&&!data.ready&&<Notice kind="locked" title="Private review is not available."/>}
 {data?.ready&&(!data.items?.length?<Notice kind="empty" title="No pending reviews"/>:data.items.map(item=><ReviewCase key={item.id} item={item} ready={!!data.ready} onDone={()=>void refresh()}/>))}
 <button type="button" disabled={loading} onClick={()=>void refresh()}>Refresh review queue</button></section>;
}
export function FounderProfileReviews(){
 const {data,setData,error,setError,loading,refresh}=useReview("founder");
 const [trained,setTrained]=useState(false),[busy,setBusy]=useState(false);
 const online=useOnline();
 async function change(agent:Agent){setBusy(true);setError("");try{setData(await api("founder",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:agent.permitted?"revoke":"grant",agentId:agent.id,trained})}));setTrained(false);}catch(e){setError(e instanceof Error?e.message:"Permission change unavailable.");}finally{setBusy(false);}}
 if(data&&!data.enabled)return null;
 return <section className="desk-panel profile-review" aria-label="Agent photo review permissions"><h2>Agent photo reviews</h2><p>Review permissions and totals only. Customer photos do not appear in this founder workspace.</p>
 {loading&&<Notice kind="loading" title="Loading reviewer permissions…"/>}{error&&<Notice kind="error" title={error}/>}
 {data&&!data.ready&&<Notice kind="locked" title="Private storage or screening is not ready."/>}
 <dl className="review-metrics">{data?.counts?.map(c=><div key={c.state}><dt>{status[c.state]||c.state}</dt><dd>{c.total}</dd></div>)}</dl>
 <label className="review-check"><input type="checkbox" checked={trained} onChange={e=>setTrained(e.target.checked)}/> I confirm the selected agent has completed privacy and profile review training.</label>
 {data?.agents?.map(a=><div className="review-case-header" key={a.id}><div><strong>{a.name}</strong><small>{a.permitted?"Review access granted":a.qualified?"Eligible for review access":"Not eligible"}</small></div><button type="button" disabled={busy||!online||(!a.permitted&&(!a.qualified||!trained))} onClick={()=>void change(a)}>{a.permitted?"Revoke access":"Grant review access"}</button></div>)}
 <button type="button" disabled={loading||busy} onClick={()=>void refresh()}>Refresh review statistics</button></section>;
}
