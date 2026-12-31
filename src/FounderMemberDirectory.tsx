import {INTENTS} from "../shared/catalog";
import {useEffect,useState} from "react";
import {Notice,readAccountJson,useOnline} from "./ExperienceState";
import "./founder-member-directory.css";

const groups=[["all","All members"],["female","Women"],["male","Men"],["nonbinary","Nonbinary"],["undeclared","Not specified"]] as const;
type Gender=typeof groups[number][0];
type MediaRef={source:"telegram"|"website";id:string};
type Flag="policy_violation"|"wrong_person"|"other";
type MediaItem=MediaRef&{type:"photo"|"video";moderation:string|null;flag:Flag|null};
type Row={phone?:string;telegramId?:string;age?:number;city?:string;area?:string;lga?:string;region?:string;visibility?:string;interests?:string;portraitRef?:string;hasPortrait?:boolean;crownPhoto?:string;name:string;gender:Exclude<Gender,"all">;status:string;registeredAt:string;ageStatus:string;telegramLinked:number;media?:{count:number;anchor:MediaRef|null;photo:MediaRef|null}};
type Directory={total:number;page:number;mediaUnavailable?:boolean;totals:Record<Exclude<Gender,"all">,number>;members:Row[]};
type MediaList={total:number;page:number;items:MediaItem[]};
const count=new Intl.NumberFormat("en-NG");
const ageLabel:Record<string,string>={passed:"Age verified",pending:"Age check pending",failed:"Age check unsuccessful",unverified:"Age not verified"};
const statuses:Record<string,string>={pending:"Onboarding",active:"Active",suspended:"Suspended"};
const flags:Record<Flag,string>={policy_violation:"Content concern",wrong_person:"Possible wrong person",other:"Other concern"};
const route="/api/founder-workspace";
const keyFor=(ref:MediaRef)=>ref.source+":"+ref.id;
const memberPath=(anchor:MediaRef,extra:Record<string,string>={})=>route+"?"+new URLSearchParams({memberMedia:anchor.id,anchorSource:anchor.source,...extra});
const previewPath=(anchor:MediaRef,item:MediaRef)=>memberPath(anchor,{item:item.id,itemSource:item.source});
function MemberPortrait({member:m}:{member:Row}){
 const [index,next]=useState(0);
 const ref=m.portraitRef?route+"?portrait="+encodeURIComponent(m.portraitRef):"";
 const photo=m.media?.photo;
 const options=[
  m.hasPortrait&&ref&&[ref+"&kind=profile","Profile"],
  photo&&[previewPath(photo,photo),"Album"],
  m.crownPhoto&&["/api/crown?photo="+encodeURIComponent(m.crownPhoto),"Crown"],
  m.telegramLinked===1&&ref&&[ref+"&kind=telegram","Telegram"]
 ].filter((v):v is string[]=>Array.isArray(v));
 const current=options[index];
 return <div><div className="founder-member-portrait">
 {current?<img key={current[0]} src={current[0]} alt={m.name+" · "+current[1]} width={72} height={84} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={()=>next(i=>i+1)}/>:<span className="founder-member-no-photo"><b style={{fontSize:22}}>{m.name==="Unnamed member"?"—":m.name.trim().slice(0,1).toUpperCase()}</b><span>{options.length?"Unavailable":"No picture"}</span></span>}
 </div>{current&&<small>{current[1]}</small>}</div>;
}
function MediaReview({member,anchor,onClose}:{member:string;anchor:MediaRef;onClose:()=>void}){
 const [data,setData]=useState<MediaList|null>(null),[page,setPage]=useState(0),[retry,setRetry]=useState(0),[selectedKey,setSelectedKey]=useState(keyFor(anchor)),[error,setError]=useState("");
 const [reason,setReason]=useState<Flag|"">(""),[busy,setBusy]=useState(false),[note,setNote]=useState(""),[previewFailed,setPreviewFailed]=useState(false),[previewReady,setPreviewReady]=useState(false);
 const online=useOnline();
 useEffect(()=>{
  const controller=new AbortController();setData(null);setError("");setNote("");setReason("");setPreviewFailed(false);setPreviewReady(false);
  void readAccountJson<MediaList>(memberPath(anchor,{mediaPage:String(page)}),{cache:"no-store",signal:controller.signal}).then(result=>{
   if(controller.signal.aborted)return;
   setData(result);setSelectedKey(current=>result.items.some(item=>keyFor(item)===current)?current:result.items[0]?keyFor(result.items[0]):"");
  }).catch(e=>{if(!controller.signal.aborted)setError(e instanceof Error?e.message:"Could not load profile media.");});
  return ()=>controller.abort();
 },[anchor.id,anchor.source,page,retry]);
 const selected=data?.items.find(item=>keyFor(item)===selectedKey);
 function choose(item:MediaItem){
  setSelectedKey(keyFor(item));setReason("");setNote("");setPreviewFailed(false);setPreviewReady(false);
 }
 async function save(next:Flag|"clear"){
  if(!selected||busy||!online)return;
  setBusy(true);setNote("");setError("");
  const item=selected, itemKey=keyFor(item);
  try{
   const result=await readAccountJson<{flag:Flag|null}>(route,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:"setMemberMediaFlag",anchorId:anchor.id,anchorSource:anchor.source,source:item.source,id:item.id,reason:next})});
   setData(current=>current?{...current,items:current.items.map(i=>keyFor(i)===itemKey?{...i,flag:result.flag}:i)}:null);
   setReason("");
   setNote(next==="clear"?"Flag cleared.":"Flag saved for follow-up. The file and its sharing permissions are unchanged.");
  }catch(e){setNote(e instanceof Error?e.message:"Could not save the flag. Refresh the media list before retrying.");}
  finally{setBusy(false);}
 }
 return <section className="founder-media-review" aria-label={"Media review for "+member}>
  <header className="founder-media-heading"><h3>Profile media</h3><button className="founder-light-action" type="button" disabled={busy} onClick={onClose}>Close</button></header>
  <p className="member-note">Private safety review only. Flags mark files for follow-up without removing them or changing who can see them.</p>
  {error?<Notice kind="error" title={error} onRetry={()=>setRetry(r=>r+1)} disabled={!online||busy}/>:!data?<p role="status">Loading media…</p>:<>{data.items.length===0?<p>No current media to review.</p>:<>
   <div className="founder-media-list" role="group" aria-label="Uploaded files">
    {data.items.map((item,index)=><button className="founder-media-select" key={keyFor(item)} type="button" aria-pressed={selectedKey===keyFor(item)} disabled={busy} onClick={()=>choose(item)}><span>{item.type==="photo"?"Photo":"Video"} {data.page*20+index+1}</span><small>{item.source==="telegram"?"Telegram":"Website"}{item.flag?" · Flagged":""}</small></button>)}
   </div>
   {selected&&<>
    <div className="founder-media-preview" key={keyFor(selected)}>
     {previewFailed?<p role="status">This preview is unavailable.</p>:selected.type==="photo"?<img src={previewPath(anchor,selected)} alt={member+"’s selected profile photo"} referrerPolicy="no-referrer" onLoad={()=>setPreviewReady(true)} onError={()=>{setPreviewFailed(true);setPreviewReady(false);}}/>:
      <video src={previewPath(anchor,selected)} aria-label={member+"’s selected profile video"} controls playsInline preload="none" onLoadedData={()=>setPreviewReady(true)} onError={()=>{setPreviewFailed(true);setPreviewReady(false);}}/>}
    </div>
    <div className="founder-media-actions">
     {selected.moderation&&<small>Media review: {selected.moderation==="approved"?"Approved":"Awaiting review"}</small>}
     {selected.flag?<><span className="founder-media-flag">Flagged · {flags[selected.flag]}</span><button className="founder-light-action" type="button" disabled={busy||!online} onClick={()=>void save("clear")}>{busy?"Saving…":"Clear flag"}</button></>:<>
      <label>Flag reason<select value={reason} disabled={busy||!online} onChange={e=>setReason(e.target.value as Flag|"")}><option value="">Choose a reason</option>{Object.entries(flags).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
      <button className="founder-light-action" type="button" disabled={busy||!online||!reason||!previewReady} onClick={()=>{if(reason)void save(reason);}}>{busy?"Saving…":"Flag media"}</button>
      {!previewReady&&!previewFailed&&<small>Open the photo or play the video before flagging it.</small>}
     </>}
     {note&&<p role="status">{note}</p>}
    </div>
   </>}
  </>}
  {data.total>20&&<nav className="founder-pager" aria-label="Media pages"><button className="founder-light-action" type="button" disabled={busy||data.page===0} onClick={()=>setPage(data.page-1)}>Previous</button><span>Page {data.page+1} of {Math.ceil(data.total/20)}</span><button className="founder-light-action" type="button" disabled={busy||(data.page+1)*20>=data.total} onClick={()=>setPage(data.page+1)}>Next</button></nav>}
  <button className="founder-light-action" type="button" disabled={busy||!online} onClick={()=>setRetry(r=>r+1)}>Refresh media</button>
  </>}
 </section>;
}
export default function FounderMemberDirectory(){
 const [q,search]=useState(""),[ready,filterReady]=useState(false);
 const [gender,setGender]=useState<Gender>("all"),[page,setPage]=useState(0),[retry,setRetry]=useState(0);
 const [data,setData]=useState<Directory|null>(null),[error,setError]=useState(""),[open,setOpen]=useState("");
 const online=useOnline();
 useEffect(()=>{
  const controller=new AbortController();setData(null);setError("");setOpen("");
  const timer=setTimeout(()=>void readAccountJson<Directory>(route+"?"+new URLSearchParams({memberPage:String(page),gender,q,ready:ready?"1":"0"}),{cache:"no-store",signal:controller.signal})
   .then(result=>{if(!controller.signal.aborted)setData(result);})
   .catch(e=>{if(!controller.signal.aborted)setError(e instanceof Error?e.message:"Could not load members.");}),q?250:0);
  return ()=>{clearTimeout(timer);controller.abort()};
 },[gender,page,retry,q,ready]);
 const label=(g:Gender)=>groups.find(([key])=>key===g)?.[1]??"Not specified";
 const totals=data?.totals;
 return <section id="founder-members" className="task-surface founder-member-directory" tabIndex={-1} aria-label="Member directory">
  <p className="member-note">Suggest introductions only for verified members who are discoverable.</p>
  <div className="member-form"><label>Find by name, town or area<input type="search" value={q} maxLength={60} onChange={e=>{search(e.target.value);setPage(0)}}/></label><label>Show<select value={ready?"ready":"all"} onChange={e=>{filterReady(e.target.value==="ready");setPage(0)}}><option value="all">All accounts</option><option value="ready">Verified and discoverable</option></select></label><label>Category<select value={gender} onChange={e=>{setGender(e.target.value as Gender);setPage(0);}}>{groups.map(([g,l])=><option value={g} key={g}>{l}{totals?" ("+count.format(g==="all"?Object.values(totals).reduce((a,b)=>a+b,0):totals[g])+")":""}</option>)}</select></label></div>
  {error?<Notice kind="error" title={error} onRetry={()=>setRetry(r=>r+1)} disabled={!online}/>:!data?<p role="status">Loading members…</p>:<>
   <p role="status">{count.format(data.total)} {data.total===1?"member":"members"}</p>{data.mediaUnavailable&&<Notice kind="info" title="Media lookup is temporarily unavailable." detail="You can still review account status." onRetry={()=>setRetry(r=>r+1)} disabled={!online}/>}
   {data.members.length===0?<Notice kind="missing" title="No members in this category yet."/>:<div className="founder-records">{data.members.map((m,i)=>{
    const anchor=m.media?.anchor,photo=m.media?.photo??null,rowKey=anchor?keyFor(anchor):"member-"+i;
    return <article className="desk-entry founder-record founder-member-record" key={rowKey}>
     <div className="founder-member-row">
      <MemberPortrait key={m.portraitRef||m.crownPhoto||(photo?keyFor(photo):"empty")} member={m}/>
      <div className="founder-member-detail"><strong>{m.name}{m.age?" · "+m.age:" · Age not provided"}</strong>
       <span>{[...new Set([m.area,m.city,m.lga,m.region].filter(Boolean))].join(", ")||"Location not provided"}</span>
       <small>{m.visibility==="discovery"&&m.ageStatus==="passed"&&m.status==="active"?"Discoverable":"Private"}</small>
       {m.visibility==="discovery"&&m.ageStatus==="passed"&&m.interests&&<small>{INTENTS.filter(i=>m.interests?.split(",").includes(i.id)).map(i=>i.label).join(" · ")}</small>}<small>{label(m.gender)} · {statuses[m.status]??"Unavailable"}</small><small>{ageLabel[m.ageStatus]??"Age status unavailable"} · {m.telegramLinked?"Telegram linked":"Telegram not linked"}</small>{m.telegramId&&<a href={"tg://user?id="+encodeURIComponent(m.telegramId)}>Telegram · {m.telegramId}</a>}{m.phone&&<a href={"tel:"+m.phone}>{m.phone}</a>}
       {anchor?<button type="button" className="founder-light-action founder-media-open" aria-expanded={open===rowKey} onClick={()=>setOpen(current=>current===rowKey?"":rowKey)}>{open===rowKey?"Hide media":"Review media"} · {m.media?.count??0}</button>:<small>{data.mediaUnavailable?"Media lookup unavailable":"No album uploads"}</small>}
      </div>
     </div>
     {anchor&&open===rowKey&&<MediaReview member={m.name} anchor={anchor} onClose={()=>setOpen("")}/>}
    </article>;
   })}</div>}
   {data.total>20&&<nav className="founder-pager" aria-label="Member pages"><button type="button" className="founder-light-action" disabled={data.page===0} onClick={()=>setPage(data.page-1)}>Previous</button><span>Page {data.page+1} of {Math.ceil(data.total/20)}</span><button type="button" className="founder-light-action" disabled={(data.page+1)*20>=data.total} onClick={()=>setPage(data.page+1)}>Next</button></nav>}
  </>}
 </section>;
}
