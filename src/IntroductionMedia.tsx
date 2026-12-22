import {CompletionDialog} from "./CompletionDialog";
import {useEffect,useRef,useState,type FormEvent} from "react";
import {Notice,useOnline} from "./ExperienceState";
import "./introduction-media.css";

const endpoint="/api/profile-media";
const maxUploadBytes=15*1024*1024;
const uploadTypes=new Set(["image/jpeg","image/png","image/webp","video/mp4","video/webm"]);
const fileSize=(size:number)=>size>=1024*1024?(size/(1024*1024)).toFixed(1)+" MB":Math.max(1,Math.ceil(size/1024))+" KB";
const auth=(init?:string):Record<string,string>=>init?{authorization:"tma "+init}:{};
const kind=(type:string)=>type==="video"?"Video":"Photo";
const label=(item:{type:string;createdAt:string})=>kind(item.type)+" · "+new Date(item.createdAt.replace(" ","T").replace(/Z?$/,"Z")).toLocaleDateString();

async function mediaApi<T>(suffix="",options?:RequestInit){
 const writing=options?.method==="POST";
 const unavailable=writing?"We couldn’t confirm this change. Refresh the media list before trying again.":"We couldn’t load private media. Check your connection and try again.";
 const timeout=writing?undefined:AbortSignal.timeout(12000);
 const signal=timeout&&options?.signal?AbortSignal.any([timeout,options.signal]):timeout||options?.signal;
 let response:Response,payload:(T&{error?:string})|null;
 try{
  response=await fetch(endpoint+suffix,{...options,signal});
  payload=await response.json() as T&{error?:string};
 }catch{throw new Error(unavailable);}
 if(!response.ok)throw new Error(payload?.error||unavailable);
 if(!payload||typeof payload!=="object")throw new Error(unavailable);
 return payload;
}

/** Report actual transmitted bytes. A full upload is not acceptance. No replay. */
function uploadPrivateMedia(file:File,init:string|undefined,onProgress:(fraction:number|null)=>void,signal:AbortSignal){
 return new Promise<{ok:true;id:string;status:"pending"}>((resolve,reject)=>{
  const xhr=new XMLHttpRequest();
  const uncertain=()=>new Error("The upload could not be confirmed. Refresh the media list before trying again.");
  const abort=()=>xhr.abort();
  const cleanup=()=>signal.removeEventListener("abort",abort);
  xhr.open("POST",endpoint);
  xhr.timeout=90000;
  for(const [key,value] of Object.entries(auth(init)))xhr.setRequestHeader(key,value);
  xhr.upload.onprogress=event=>onProgress(event.lengthComputable&&event.total>0?Math.min(1,event.loaded/event.total):null);
  xhr.onload=()=>{
   cleanup();
   try{
    const payload=JSON.parse(xhr.responseText);
    if(xhr.status<200||xhr.status>=300)throw new Error(typeof payload?.error==="string"?payload.error:"The upload was not accepted.");
    if(payload?.ok!==true||typeof payload.id!=="string"||!payload.id||payload.status!=="pending")throw uncertain();
    resolve(payload);
   }catch(error){reject(error instanceof SyntaxError?uncertain():error);}
  };
  xhr.onerror=xhr.ontimeout=xhr.onabort=()=>{cleanup();reject(uncertain());};
  if(signal.aborted){reject(uncertain());return;}
  signal.addEventListener("abort",abort,{once:true});
  const body=new FormData();body.set("file",file);
  try{xhr.send(body);}catch(error){cleanup();reject(error);}
 });
}

type OwnMedia={id:string;media_type:string;moderation_status:string;created_at:string;can_withdraw?:number};
type ProfileMediaState={enabled:boolean;canUpload:boolean;canWithdraw?:boolean;media:OwnMedia[]};

export function PrivateProfileMedia({init}:{init?:string}){
 const [state,setState]=useState<ProfileMediaState>();
 const [file,setFile]=useState<File>();
 const [preview,setPreview]=useState<{file:File;url:string}>();
 useEffect(()=>{
  if(!file||!file.type.startsWith("image/"))return;
  const reader=new FileReader();
  reader.onload=()=>{if(typeof reader.result==="string")setPreview({file,url:reader.result});};
  reader.readAsDataURL(file);
  return ()=>{reader.abort();setPreview(current=>current?.file===file?undefined:current);};
 },[file]);
 function clearFile(){setFile(undefined);setFileError("");if(input.current)input.current.value="";}
 const [withdrawId,setWithdrawId]=useState("");
 const [fileError,setFileError]=useState("");
 const online=useOnline();
 const [loading,setLoading]=useState(true);
 const [busy,setBusy]=useState(false);
 const [notice,setNotice]=useState("");
 const [error,setError]=useState("");
 const input=useRef<HTMLInputElement>(null);
 const upload=useRef<AbortController|null>(null);
 const [uploadProgress,setUploadProgress]=useState<number|null|undefined>(undefined);

 const refresh=async(signal?:AbortSignal)=>{
  setLoading(true);
  setError("");
  try{
   const next=await mediaApi<ProfileMediaState>("",{headers:auth(init),signal});
   if(typeof next.enabled!=="boolean"||typeof next.canUpload!=="boolean"||!Array.isArray(next.media))throw new Error("The media list couldn’t be loaded.");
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
  return ()=>{controller.abort();upload.current?.abort();};
 },[init]);

 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(!file||busy||loading||!online||error)return;
  setBusy(true);
  setError("");
  setNotice("");
  const controller=new AbortController();upload.current=controller;setUploadProgress(null);
  try{
   await uploadPrivateMedia(file,init,setUploadProgress,controller.signal);
   if(controller.signal.aborted)return;
   clearFile();
   setNotice("File submitted for private review.");
   await refresh();
  }catch(cause){
   if(!controller.signal.aborted)setError(cause instanceof Error?cause.message:"The upload did not complete.");
  }finally{if(upload.current===controller)upload.current=null;if(!controller.signal.aborted){setUploadProgress(undefined);setBusy(false);}}
 }

 async function withdraw(id:string){
  if(busy||loading||!online)return;
  setBusy(true);setNotice("");setError("");
  try{
   const next=await mediaApi<{withdrawn?:boolean}>("",{method:"POST",headers:{...auth(init),"content-type":"application/json"},body:JSON.stringify({action:"withdraw",mediaId:id})});
   if(next.withdrawn!==true)throw Error("Media withdrawal could not be confirmed.");
   setWithdrawId("");
   setState(old=>old?{...old,media:old.media.filter(item=>item.id!==id)}:old);
   setNotice("Media withdrawn. Connections can no longer open it through Emorva.");
   await refresh();
  }catch(cause){setError(cause instanceof Error?cause.message:"Media withdrawal could not be confirmed.");}
  finally{setBusy(false);}
 }

 if(state&&!state.enabled&&!state.media.length&&!notice)return null;
 return <section className="introduction-media" aria-label="Private profile media">
  <h3>Private profile media</h3>
  {!online&&<Notice kind="info" title="You’re offline." detail="Reconnect to refresh or submit private media."/>}
  {loading&&<Notice kind="loading" title="Loading private media…"/>}
  {error&&<Notice kind="error" title="Private media is temporarily unavailable." detail={error} onRetry={()=>void refresh()} retryLabel="Refresh media" disabled={loading||busy||!online}/>}
  {!busy&&notice&&<CompletionDialog title={notice} onDismiss={()=>setNotice("")}/>}
  {state?.canUpload&&<form onSubmit={submit} aria-busy={busy} className="private-upload-card">
   <div className="private-upload-heading"><span className="private-upload-mark" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><rect x="4" y="10" width="16" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/></svg></span><div><h4>Add private media</h4><p>Review first. Share only when you choose.</p></div></div>
   <label className="private-upload-picker" data-disabled={busy||!online}>
    <strong>Choose a photo or video</strong><span id="private-media-format">JPG, PNG, WebP, MP4 or WebM · Up to 15 MB</span>
    <input ref={input} type="file" aria-label="Choose a photo or video" disabled={busy||!online} aria-describedby={fileError?"private-media-format private-media-file-error":"private-media-format"} aria-invalid={fileError?true:undefined} accept="image/jpeg,image/png,image/webp,video/mp4,video/webm" onChange={event=>{
     const next=event.target.files?.[0];if(!next)return;
     const problem=next.size===0?"This file is empty. Choose another photo or video.":next.size>maxUploadBytes?"This file is larger than 15 MB. Choose a smaller file.":!uploadTypes.has(next.type)?"Choose a JPG, PNG, WebP, MP4 or WebM file.":"";
     setNotice("");setFileError(problem);setFile(problem?undefined:next);
     if(problem)event.target.value="";
    }}/>
   </label>
   {fileError&&<p id="private-media-file-error" className="private-upload-error" role="alert">{fileError}</p>}
   {file&&<div className="private-upload-selection">
    {preview?.file===file?<img src={preview.url} alt="Selected photo preview"/>:<div className="private-upload-file-icon" aria-hidden="true">{file.type.startsWith("video/")?"▶":"▧"}</div>}
    <div><strong>{file.name}</strong><p>{file.type.startsWith("video/")?"Video":"Photo"} · {fileSize(file.size)} · {busy?"Submitting for review":"Not uploaded yet"}</p></div>
    <button className="member-secondary" type="button" disabled={busy} onClick={clearFile}>Remove file</button>
   </div>}
   {uploadProgress!==undefined&&<div className="media-upload-progress" role="status"><Notice kind="upload" title={uploadProgress===1?"Waiting for Emorva to confirm receipt.":"Uploading private media."}/><progress aria-label="Upload progress" max={1} value={uploadProgress??undefined}/>{uploadProgress!==null&&<span>{Math.floor(uploadProgress*100)}% transferred</span>}</div>}
   <button className="member-primary private-upload-submit" type="submit" disabled={!file||busy||loading||!online||!!error}>{busy?"Submitting…":"Submit for review"}</button>
  </form>}
  {state?.enabled&&!state.canUpload&&!loading&&!error&&<Notice kind="locked" title="Uploads are unavailable for this account." detail="An active account and completed age verification are required."/>}
  {state&&state.media.length>0&&<ul className="private-upload-list">{state.media.map(item=><li key={item.id}>
   <div className="private-upload-list-heading"><strong>{label({type:item.media_type,createdAt:item.created_at})}</strong><span data-status={item.moderation_status}>{item.moderation_status==="approved"?"Approved":item.moderation_status==="rejected"?"Rejected":"Awaiting review"}</span></div>
   {state.canWithdraw&&item.can_withdraw===1&&(withdrawId===item.id?<div className="introduction-media-item">
    <p>This stops sharing the file with all connections. It does not erase retained copies.</p>
    <button type="button" disabled={busy||loading||!online||!!error} onClick={()=>void withdraw(item.id)}>Confirm withdrawal</button>
    <button type="button" disabled={busy} onClick={()=>setWithdrawId("")}>Cancel</button>
   </div>:<button type="button" disabled={busy||loading||!online} onClick={()=>setWithdrawId(item.id)}>Withdraw media</button>)}
  </li>)}</ul>}
  {state?.canUpload&&!state.media.length&&!loading&&!error&&!notice&&<Notice kind="empty" title="No private media yet."/>}
  {state?.enabled&&!error&&<button type="button" disabled={loading||busy||!online} onClick={()=>void refresh()}>Refresh review status</button>}
 </section>;
}

type SharedMedia={id:string;type:string;createdAt:string};
type ConnectionMediaState={available:boolean;incoming?:SharedMedia[];own?:Array<SharedMedia&{shared:boolean}>};

export function IntroductionMedia({connectionId}:{connectionId:string}){
 const [state,setState]=useState<ConnectionMediaState>();
 const [open,setOpen]=useState<string>();
 const online=useOnline();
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
   if(typeof next.available!=="boolean"||(next.own!==undefined&&!Array.isArray(next.own))||(next.incoming!==undefined&&!Array.isArray(next.incoming)))throw new Error("The shared media list couldn’t be loaded.");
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
  setOpen(undefined);setNotice("");
  void refresh(controller.signal);
  return ()=>controller.abort();
 },[connectionId]);

 async function change(action:"share"|"revoke",mediaId:string){
  if(busy||loading||!online||error)return;
  setBusy(true);
  setNotice("");
  setError("");
  try{
   const result=await mediaApi<{shared?:boolean}>("",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({connectionId,mediaId,action})});
   if(result.shared!==(action==="share"))throw new Error("Sharing could not be confirmed. Refresh before trying again.");
   setNotice(action==="share"?"Shared with this connection.":"Sharing stopped.");
   await refresh();
  }catch(cause){setError(cause instanceof Error?cause.message:"Couldn’t update sharing.");}
  finally{setBusy(false);}
 }

 if(state&&!state.available)return null;
 return <section className="introduction-media" aria-label="Media for this connection">
  {!online&&<Notice kind="info" title="You’re offline." detail="Reconnect to view or change sharing."/>}
  {loading&&<Notice kind="loading" title="Checking private media…"/>}
  {error&&<Notice kind="error" title="Shared media is temporarily unavailable." detail={error} onRetry={()=>void refresh()} retryLabel="Refresh media" disabled={loading||busy||!online}/>}
  {!busy&&notice&&<CompletionDialog title={notice} onDismiss={()=>setNotice("")}/>}
  {state?.available&&<>
   <h4>Private media</h4>
   <p>Sharing is optional. You can stop future access, but copies already saved can’t be withdrawn.</p>
   {state.own?.map(item=><div key={item.id} className="introduction-media-item">
    <span>{label(item)}</span>
    <button type="button" disabled={busy||loading||!online||!!error} onClick={()=>void change(item.shared?"revoke":"share",item.id)}>
     {item.shared?"Stop sharing":"Share with this connection"}
    </button>
   </div>)}
   {state.incoming?.map(item=><div key={item.id} className="introduction-media-item">
    <button type="button" aria-expanded={open===item.id} disabled={!online||loading||busy||!!error} onClick={()=>setOpen(open===item.id?undefined:item.id)}>
     {open===item.id?"Close":"Open"} shared {label(item)}
    </button>
    {open===item.id&&(item.type==="video"?
     <video src={endpoint+location+"&play="+item.id} controls playsInline preload="none" onError={()=>{setOpen(undefined);setError("This video is no longer available.");}}/>:
     <img src={endpoint+location+"&play="+item.id} alt="A photo shared with you for this connection" onError={()=>{setOpen(undefined);setError("This photo is no longer available.");}}/>)}
   </div>)}
   {!state.own?.length&&!state.incoming?.length&&!loading&&!error&&!notice&&<Notice kind="empty" title="No media is shared in this connection."/>}
  </>}
 </section>;
}
