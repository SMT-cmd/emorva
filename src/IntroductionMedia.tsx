import {useEffect,useRef,useState,type FormEvent} from "react";
import "./introduction-media.css";

const endpoint="/api/profile-media";
const auth=(init?:string):Record<string,string>=>init?{authorization:"tma "+init}:{};
const kind=(type:string)=>type==="video"?"Video":"Photo";
const label=(item:{type:string;createdAt:string})=>kind(item.type)+" · "+new Date(item.createdAt.replace(" ","T").replace(/Z?$/,"Z")).toLocaleDateString();

async function mediaApi<T>(suffix="",options?:RequestInit){
 const response=await fetch(endpoint+suffix,options);
 const payload=await response.json() as T&{error?:string};
 if(!response.ok)throw new Error(payload.error||"Private media is unavailable.");
 return payload;
}

type OwnMedia={id:string;media_type:string;moderation_status:string;created_at:string};
type ProfileMediaState={enabled:boolean;canUpload:boolean;media:OwnMedia[]};

export function PrivateProfileMedia({init}:{init?:string}){
 const [state,setState]=useState<ProfileMediaState>();
 const [file,setFile]=useState<File>();
 const [loading,setLoading]=useState(true);
 const [busy,setBusy]=useState(false);
 const [notice,setNotice]=useState("");
 const [error,setError]=useState("");
 const input=useRef<HTMLInputElement>(null);

 const refresh=async(signal?:AbortSignal)=>{
  setLoading(true);
  setError("");
  try{
   const next=await mediaApi<ProfileMediaState>("",{headers:auth(init),signal});
   if(!signal?.aborted)setState(next);
  }catch(cause){
   if(!signal?.aborted)setError(cause instanceof Error?cause.message:"Couldn’t load private media.");
  }finally{
   if(!signal?.aborted)setLoading(false);
  }
 };
 useEffect(()=>{
  const controller=new AbortController();
  void refresh(controller.signal);
  return ()=>controller.abort();
 },[init]);

 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(!file||busy)return;
  setBusy(true);
  setError("");
  setNotice("");
  try{
   const body=new FormData();
   body.set("file",file);
   await mediaApi("",{method:"POST",headers:auth(init),body});
   setFile(undefined);
   if(input.current)input.current.value="";
   setNotice("File submitted for private review.");
   await refresh();
  }catch(cause){
   setError(cause instanceof Error?cause.message:"The upload did not complete.");
  }finally{setBusy(false);}
 }

 if(state&&!state.enabled&&!state.media.length)return null;
 return <section className="introduction-media" aria-label="Private profile media">
  <h3>Private profile media</h3>
  {loading&&<p role="status">Loading media…</p>}
  {error&&<p role="alert">{error} <button type="button" disabled={loading||busy} onClick={()=>void refresh()}>Refresh</button></p>}
  {notice&&<p role="status">{notice}</p>}
  {state?.canUpload&&<form onSubmit={submit}>
   <p>JPEG, PNG, WebP, MP4 or WebM up to 15 MB. Approved files stay private until you choose to share one with a connection.</p>
   <label>Choose a photo or video
    <input ref={input} type="file" disabled={busy} accept="image/jpeg,image/png,image/webp,video/mp4,video/webm" onChange={event=>setFile(event.target.files?.[0])}/>
   </label>
   <button type="submit" disabled={!file||busy}>{busy?"Submitting…":"Submit for review"}</button>
  </form>}
  {state?.enabled&&!state.canUpload&&<p>Age assurance is required before uploading.</p>}
  {state&&state.media.length>0&&<ul>{state.media.map(item=><li key={item.id}>
   {label({type:item.media_type,createdAt:item.created_at})} · {item.moderation_status==="approved"?"Approved":item.moderation_status==="rejected"?"Rejected":"Awaiting review"}
  </li>)}</ul>}
  {state?.enabled&&!state.media.length&&!loading&&<p>No private media yet.</p>}
  {state?.enabled&&!error&&<button type="button" disabled={loading||busy} onClick={()=>void refresh()}>Refresh review status</button>}
 </section>;
}

type SharedMedia={id:string;type:string;createdAt:string};
type ConnectionMediaState={available:boolean;incoming?:SharedMedia[];own?:Array<SharedMedia&{shared:boolean}>};

export function IntroductionMedia({connectionId}:{connectionId:string}){
 const [state,setState]=useState<ConnectionMediaState>();
 const [open,setOpen]=useState<string>();
 const [busy,setBusy]=useState(false);
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 const location="?"+new URLSearchParams({connectionId});
 const refresh=async(signal?:AbortSignal)=>{
  setLoading(true);
  setError("");
  try{
   const next=await mediaApi<ConnectionMediaState>(location,{signal});
   if(!signal?.aborted){
    setState(next);
    setOpen(current=>next.incoming?.some(item=>item.id===current)?current:undefined);
   }
  }catch(cause){
   if(!signal?.aborted)setError(cause instanceof Error?cause.message:"Couldn’t load shared media.");
  }finally{if(!signal?.aborted)setLoading(false);}
 };
 useEffect(()=>{
  const controller=new AbortController();
  setState(undefined);
  setOpen(undefined);
  void refresh(controller.signal);
  return ()=>controller.abort();
 },[connectionId]);

 async function change(action:"share"|"revoke",mediaId:string){
  if(busy)return;
  setBusy(true);
  setNotice("");
  setError("");
  try{
   await mediaApi("",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({connectionId,mediaId,action})});
   setNotice(action==="share"?"Shared with this connection.":"Sharing stopped.");
   await refresh();
  }catch(cause){setError(cause instanceof Error?cause.message:"Couldn’t update sharing.");}
  finally{setBusy(false);}
 }

 if(state&&!state.available)return null;
 return <section className="introduction-media" aria-label="Media for this connection">
  {loading&&<p role="status">Checking private media…</p>}
  {error&&<p role="alert">{error} <button type="button" disabled={loading||busy} onClick={()=>void refresh()}>Refresh</button></p>}
  {notice&&<p role="status">{notice}</p>}
  {state?.available&&<>
   <h4>Private media</h4>
   <p>Sharing is optional. You can stop future access, but copies already saved can’t be withdrawn.</p>
   {state.own?.map(item=><div key={item.id} className="introduction-media-item">
    <span>{label(item)}</span>
    <button type="button" disabled={busy||loading} onClick={()=>void change(item.shared?"revoke":"share",item.id)}>
     {item.shared?"Stop sharing":"Share with this connection"}
    </button>
   </div>)}
   {state.incoming?.map(item=><div key={item.id} className="introduction-media-item">
    <button type="button" aria-expanded={open===item.id} onClick={()=>setOpen(open===item.id?undefined:item.id)}>
     {open===item.id?"Close":"Open"} shared {label(item)}
    </button>
    {open===item.id&&(item.type==="video"?
     <video src={endpoint+location+"&play="+item.id} controls playsInline preload="none" onError={()=>setError("This video is no longer available.")}/>:
     <img src={endpoint+location+"&play="+item.id} alt="A photo shared with you for this connection" onError={()=>setError("This photo is no longer available.")}/>)}
   </div>)}
   {!state.own?.length&&!state.incoming?.length&&<p>No media is shared in this connection.</p>}
  </>}
 </section>;
}
