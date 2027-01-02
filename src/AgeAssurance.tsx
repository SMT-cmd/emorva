import {Reviewer} from "./ReviewInbox";
import {ageReviewId} from "../shared/app-navigation";
import {useEffect,useId,useRef,useState,type FormEvent} from "react";
import "./age-declaration.css";

export function isAgeCheckReturn(value:Location|URL=window.location){
 return /^\/app\/?$/.test(value.pathname)&&new URLSearchParams(value.search).get("age-check")==="return";
}
type ReviewState="pending"|"passed"|"retry"|"withdrawn"|"expired"|"unavailable";
type Review={id:string;age:number;currentAge:number|null;name:string;submitted:number;decided?:number|null;state?:ReviewState};
type ReviewQuery={page:number;historyPage:number;target:string|null};
type Result={connected?:boolean;confirmed?:boolean;url?:string;pairPending?:boolean;linked?:boolean;state?:string;id?:string;items?:Review[];history?:Review[];pendingTotal?:number;historyTotal?:number;pageSize?:number;selected?:Review;document?:string;selfie?:string;error?:string};
async function api(init:string,body?:object,queue:boolean|ReviewQuery=false):Promise<Result>{
 const params=queue?new URLSearchParams({queue:"1"}):null;
 if(params&&typeof queue==="object"){params.set("page",String(queue.page));params.set("historyPage",String(queue.historyPage));if(queue.target)params.set("review",queue.target)}
 const r=await fetch("/api/age-assurance"+(params?"?"+params.toString():""),{
  method:body?"POST":"GET",cache:"no-store",credentials:"same-origin",
  headers:{"Content-Type":"application/json",...(init?{Authorization:"tma "+init}:{})},
  body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(60000)
 });
 const data=await r.json().catch(()=>{throw Error(r.status===401||r.status===403?"Sign in to Emorva in your browser and try again.":"Age review did not return a readable response. Please try again.")}) as Result;
 if(!r.ok)throw Error(data.error||"Please refresh and try again.");
 return data;
}
const unreadable="Couldn’t open this photo. Try a JPG or PNG, or choose a screenshot of the photo.";
function timed<T>(work:Promise<T>,ms:number){
 return new Promise<T>((resolve,reject)=>{
  const timer=setTimeout(()=>reject(Error(unreadable)),ms);
  work.then(resolve,reject).finally(()=>clearTimeout(timer));
 });
}
export async function decodePhoto(file:File):Promise<ImageBitmap|HTMLImageElement>{
 // Some mobile pickers omit MIME types or return generic content URIs.
 // Read the bytes before releasing the file input and only decode raster images.
 const raw=await timed(new Promise<ArrayBuffer>((resolve,reject)=>{
  const reader=new FileReader();
  reader.onload=()=>resolve(reader.result as ArrayBuffer);
  reader.onerror=reader.onabort=()=>reject(Error("Couldn’t read this photo. Save it to your phone and choose it again."));
  reader.readAsArrayBuffer(file);
 }),20000);
 const bytes=new Uint8Array(raw,0,Math.min(32,raw.byteLength));
 const tag=String.fromCharCode(...bytes);
 const type=tag.startsWith("\xff\xd8\xff")?"jpeg":tag.startsWith("\x89PNG\r\n\x1a\n")?"png":
  tag.startsWith("RIFF")&&tag.slice(8,12)==="WEBP"?"webp":
  tag.slice(4,8)==="ftyp"&&/^(avif|avis|heic|heix|mif1|hevc|heif)/.test(tag.slice(8))?(tag.slice(8,10)==="av"?"avif":"heic"):"";
 if(!type)throw Error("Choose a photo under 20 MB. Try a JPG, PNG or WebP.");
 const blob=new Blob([raw],{type:"image/"+type});
 if(typeof createImageBitmap==="function"){
  try{return await timed(createImageBitmap(blob),8000)}catch{/* Fall back to the browser image decoder below. */}
 }
 return timed(new Promise<HTMLImageElement>((resolve,reject)=>{
  const reader=new FileReader(),image=new Image();
  const fail=()=>reject(Error(unreadable));reader.onerror=reader.onabort=fail;image.onerror=fail;
  image.onload=()=>resolve(image);
  reader.onload=()=>{image.src=String(reader.result)};
  reader.readAsDataURL(blob);
 }),15000);
}
async function photo(file:File){
 if(!file?.size||file.size>20000000)throw Error("Choose a photo under 20 MB. JPG works on most phones.");
 const image=await decodePhoto(file);
 const canvas=document.createElement("canvas");
 try{
  const w="naturalWidth" in image?image.naturalWidth:image.width,h="naturalHeight" in image?image.naturalHeight:image.height;
  if(Math.min(w,h)<200)throw Error("Choose a larger, clearer photo.");
  const scale=Math.min(1,1600/Math.max(w,h));
  canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);
  const ctx=canvas.getContext("2d");
  if(!ctx)throw Error("Try another browser to prepare your photos.");
  ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(image,0,0,canvas.width,canvas.height);
  for(const q of [.88,.75,.58]){
   const value=canvas.toDataURL("image/jpeg",q);
   if(value.startsWith("data:image/jpeg;base64,")&&value.length>=500&&value.length<=2000000)return value;
  }
  throw Error("Please choose a smaller photo.");
 }finally{canvas.width=canvas.height=0;if("close" in image)image.close()}
}
const message=(e:unknown)=>e instanceof Error?e.message:"Please check your connection.";
type PhotoChoice={state:"empty"|"preparing"|"ready"|"error";data?:string;error?:string};
const emptyPhoto:PhotoChoice={state:"empty"};
function PhotoField({name,title,hint,choice,onChange,disabled}:{name:"selfie"|"document";title:string;hint:string;choice:PhotoChoice;onChange:(value:PhotoChoice)=>void;disabled:boolean}){
 const sequence=useRef(0),fieldId=useId();
 useEffect(()=>()=>{sequence.current++},[]);
 async function pick(file?:File){
  if(!file)return;
  const version=++sequence.current;
  onChange({state:"preparing"});
  try{
   const data=await photo(file);
   if(sequence.current===version)onChange({state:"ready",data});
  }catch(e){if(sequence.current===version)onChange({state:"error",error:message(e)})}
 }
 const status=choice.state==="ready"?"Photo ready":choice.state==="preparing"?"Preparing photo…":choice.state==="error"?"Choose another photo":"Not added";
 return <div className="age-photo-field">
  <label className="age-photo" data-state={choice.state}>
   <span className="age-photo-preview" aria-hidden="true">{choice.data?<img src={choice.data} alt="" loading="eager" onError={()=>onChange({state:"error",error:unreadable})}/>:<svg width="25" height="25" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">{name==="selfie"?<><circle cx="12" cy="8" r="3.5"/><path d="M5 20v-2a7 7 0 0 1 14 0v2"/></>:<><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8.5" cy="10" r="2"/><path d="M5.5 15a3 3 0 0 1 6 0m2.5-5h4m-4 4h4"/></>}</svg>}</span>
   <span className="age-photo-copy"><b>{title}</b><small id={fieldId+"-hint"}>{hint}</small><small className="age-photo-status" id={fieldId+"-status"} aria-live="polite">{status}</small></span>
   <strong aria-hidden="true">{choice.state==="ready"?"Change":choice.state==="preparing"?"Wait":"Add"}</strong>
   <input type="file" name={name} accept="image/*" aria-label={title} aria-describedby={fieldId+"-hint "+fieldId+"-status"+(choice.error?" "+fieldId+"-error":"")} aria-invalid={choice.state==="error"} disabled={disabled} onChange={e=>{const file=e.currentTarget.files?.[0];const input=e.currentTarget;void pick(file).finally(()=>{if(input.files?.[0]===file)input.value=""})}}/>
  </label>
  {choice.error&&<p className="age-photo-error" id={fieldId+"-error"} role="alert">{choice.error}</p>}
 </div>
}
export default function AgeAssurance({init,age,onVerified,linked,onSubmitted,onContinue}:{onSubmitted?:()=>void;onContinue?:()=>void;linked:boolean;init:string;age:number;onVerified:()=>Promise<boolean>}){
 const [result,setResult]=useState<Result>({}),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const [headshot,setHeadshot]=useState<PhotoChoice>(emptyPhoto),[idPhoto,setIdPhoto]=useState<PhotoChoice>(emptyPhoto),[accepted,setAccepted]=useState(false);
 const privacyId=useId();
 const ready=headshot.state==="ready"&&idPhoto.state==="ready"&&!!headshot.data&&!!idPhoto.data;
 const count=Number(headshot.state==="ready")+Number(idPhoto.state==="ready");
 async function update(body?:object){
  setBusy(true);setError("");
  try{
   const data=await api(init,body);
   if(!data.state)throw Error("Age review is currently unavailable.");
   if(data.state==="passed"&&!await onVerified()){setError("Your account status hasn’t updated yet. Refresh status.");return;}
   setResult(data);
   if(data.state==="pending"&&body&&"action" in body&&body.action==="submit")onSubmitted?.();
   if(data.state==="pending"||data.state==="passed"){setHeadshot(emptyPhoto);setIdPhoto(emptyPhoto);setAccepted(false)}
  }catch(e){setError(message(e))}
  finally{setBusy(false)}
 }
 useEffect(()=>{void update()},[init]);
 useEffect(()=>{
  if(result.state!=="pending"||busy)return;
  let active=true;
  const poll=async()=>{
   if(document.hidden)return;
   try{
    const data=await api(init);
    if(!active||!data.state||data.state==="pending")return;
    if(data.state==="passed"&&!await onVerified()){if(active)setError("Your account status hasn’t updated yet. Refresh status.");return;}
    if(active)setResult(data);
   }catch{/* Preserve the last confirmed status when offline. */}
  };
  const t=setInterval(poll,45000);
  document.addEventListener("visibilitychange",poll);
  return ()=>{active=false;clearInterval(t);document.removeEventListener("visibilitychange",poll)};
 },[result.state,busy,init]);
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(busy||!ready||!accepted)return;
  const f=new FormData(e.currentTarget);
  if(idPhoto.data===headshot.data){setError("Please use a separate headshot and ID photo.");return}
  await update({action:"submit",matchAgent:f.get("reviewAgent"),agentEvidenceConsent:f.has("reviewAgent"),telegram:f.has("telegram"),age,document:idPhoto.data,selfie:headshot.data,consent:accepted,version:"manual-v1"});
 }
 return <section className="account-age-declaration age-verification-card" aria-label="18+ age verification" aria-busy={busy}>
 {result.state==="pending"?<>
  <div className="age-review-state" role="status"><span aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg></span><div><h3>Awaiting review</h3><p>Both photos received. You can leave this screen and return later.</p></div></div>
  {onContinue?<button type="button" className="member-primary" onClick={onContinue}>Continue with profile</button>:<a className="member-primary" href="/crown#leaderboard">Continue to Crown</a>}
  <details><summary>Need to replace your photos?</summary><p>Withdrawing removes both photos and cancels this review.</p><button type="button" className="member-secondary" disabled={busy} onClick={()=>void update({action:"withdraw",id:result.id})}>Withdraw and remove photos</button></details>
 </>:!result.state||result.state==="passed"?<p role="status">{busy?"Checking your status…":result.state==="passed"?"Age verified.":"Refresh to check your status."}</p>:!age?<p>Save your profile with your age first, then add the two photos when you're ready.</p>:<>
  <div className="age-verification-intro">
   <div className="age-verification-title"><span className="age-adult-badge" aria-label="18 and older">18+</span><h3>{result.state==="expired"?"Send new photos":result.state==="retry"?"Send clearer photos":"Verify your age with two photos"}</h3></div>
   <p>Confirm your declared age ({age}) with a headshot and photo ID.</p>
   {result.state==="expired"&&<p className="age-photo-error">Your previous review expired. Please add both photos again.</p>}
  </div>
  <form onSubmit={submit}>
   <div className="age-upload-progress" aria-live="polite"><span>Photos</span><b>{count} of 2 added</b></div>
   <PhotoField name="selfie" title="1. Headshot" hint="A clear, recent photo of your face" choice={headshot} onChange={value=>{setHeadshot(value);setError("")}} disabled={busy}/>
   <PhotoField name="document" title="2. Photo ID" hint="Any valid ID showing your age or birth date" choice={idPhoto} onChange={value=>{setIdPhoto(value);setError("")}} disabled={busy}/>
   <div className="age-privacy-note" id={privacyId}><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/></svg><p>Your photos stay private. They never appear on your profile. We delete them after review or withdrawal, and within 7 days at the latest.</p></div>
   <label className="account-age-confirmation age-consent"><input type="checkbox" checked={accepted} onChange={e=>setAccepted(e.target.checked)} required name="accept" aria-describedby={privacyId} disabled={busy}/><span>I’m 18 or older and agree to private storage of both photos to check my age and compare my face.</span></label>
   {error&&<p className="age-photo-error" role="alert">{error}</p>}
   <button type="submit" className="member-primary age-submit" disabled={busy||!ready||!accepted}>{busy?"Submitting…":"Submit for review"}</button>
   <Reviewer/>
   <label className="account-age-confirmation age-telegram-option"><input type="checkbox" defaultChecked name="telegram" disabled={busy}/><span>Notify me on Telegram when reviewed.{!linked&&" Link later."}</span></label>
   <details><summary>Photo tips &amp; help</summary><p>Use even lighting with no glare. Keep your face, date of birth or age visible. You may cover your ID number, address and unrelated details. Choose a clear JPG or PNG under 20 MB if other formats fail. Never send ID photos through chat.</p></details>
  </form>
 </>}
 {error&&(!result.state||result.state==="pending"||result.state==="passed"||!age)&&<p className="age-photo-error" role="alert">{error}</p>}
 {(error||!result.state||result.state==="pending"||result.state==="passed")&&<button type="button" className="member-secondary" disabled={busy} onClick={()=>void update()}>Refresh status</button>}
 </section>
}

export function AgeQueue(){
 const [paired,setPaired]=useState(false),[url,setUrl]=useState(""),[notice,setNotice]=useState("");
 const [query,setQuery]=useState<ReviewQuery>(()=>({page:0,historyPage:0,target:ageReviewId(location.hash)}));
 const [rows,setRows]=useState<Review[]>([]),[history,setHistory]=useState<Review[]>([]),[selected,setSelected]=useState<Review>(),[pendingTotal,setPendingTotal]=useState(0),[historyTotal,setHistoryTotal]=useState(0),[pageSize,setPageSize]=useState(50),[queueLoaded,setQueueLoaded]=useState(false);
 const [item,setItem]=useState<Review>(),[photos,setPhotos]=useState<Result>(),[busy,setBusy]=useState(false),[error,setError]=useState(""),[loaded,setLoaded]=useState<{document:boolean;selfie:boolean}>({document:false,selfie:false});
 const requestVersion=useRef(0), reviewHeading=useRef<HTMLHeadingElement>(null);
 function close(){requestVersion.current++;setItem(undefined);setPhotos(undefined);setLoaded({document:false,selfie:false})}
 async function act(action="list",row?:Review,options=query,force=false){
  if(busy&&!force)return;
  setBusy(true);setError("");close();
  const version=requestVersion.current;
  try{
   if(action==="view"){
    if(!row)throw Error("Select a review first.");
    setItem(row);
    const data=await api("",{action,id:row.id});
    if(version!==requestVersion.current||document.hidden)return;
    if(!data.document||!data.selfie)throw Error("Both photos could not be loaded. Retry or request new photos.");
    setPhotos(data);return;
   }
   if(action==="pair"){setUrl((await api("",{action:"pairAlerts"})).url||"");return}
   if(row){
    await api("",{action,id:row.id});
    setNotice(action==="verify"?"Age verified.":"New photos requested.");
   }
   const data=await api("",undefined,options);
   if(version!==requestVersion.current)return;
   setRows(data.items||[]);setHistory(data.history||[]);setSelected(data.selected);setQueueLoaded(true);
   setPendingTotal(data.pendingTotal??data.items?.length??0);setHistoryTotal(data.historyTotal??data.history?.length??0);setPageSize(data.pageSize??50);setPaired(!!data.confirmed);
   if(url&&!data.pairPending)setUrl("");
   const maxPage=Math.max(0,Math.ceil((data.pendingTotal??data.items?.length??0)/(data.pageSize??50))-1),maxHistoryPage=Math.max(0,Math.ceil((data.historyTotal??data.history?.length??0)/(data.pageSize??50))-1);
   if(options.page>maxPage||options.historyPage>maxHistoryPage)setQuery({...options,page:Math.min(options.page,maxPage),historyPage:Math.min(options.historyPage,maxHistoryPage)});
  }catch(e){if(version===requestVersion.current)setError(message(e))}
  finally{setBusy(false)}
 }
 useEffect(()=>()=>{requestVersion.current++},[]);
 useEffect(()=>{void act("list",undefined,query,true)},[query]);
 useEffect(()=>{const update=()=>setQuery(q=>{const target=ageReviewId(location.hash);return q.target===target?q:{page:0,historyPage:0,target}});window.addEventListener("hashchange",update);return()=>window.removeEventListener("hashchange",update)},[]);
 useEffect(()=>{if(item){reviewHeading.current?.focus();reviewHeading.current?.scrollIntoView({block:"start"});}},[item]);
 useEffect(()=>{
  if(item||busy)return;
  const refresh=()=>{if(!document.hidden)void act()};
  const timer=setInterval(refresh,url?8000:60000);
  document.addEventListener("visibilitychange",refresh);
  return ()=>{clearInterval(timer);document.removeEventListener("visibilitychange",refresh)};
 },[item,busy,url]);
 useEffect(()=>{
  if(!item)return;
  const timer=photos?setTimeout(close,180000):undefined;
  const hide=()=>{if(document.hidden)close()};
  document.addEventListener("visibilitychange",hide);
  return ()=>{if(timer!==undefined)clearTimeout(timer);document.removeEventListener("visibilitychange",hide)};
 },[item,photos]);
 const when=(value:number)=>new Date(value).toLocaleString("en-GB",{timeZone:"Africa/Lagos",dateStyle:"medium",timeStyle:"short"})+" WAT";
 const stateLabel=(state:ReviewState|undefined)=>({pending:"Awaiting review",passed:"Verified",retry:"New photos requested",withdrawn:"Withdrawn",expired:"Expired",unavailable:"No longer actionable"})[state||"pending"];
 const reviewRow=(r:Review,highlight=false)=>{
  const actionable=(r.state||"pending")==="pending";
  return <div className={"age-row"+(highlight?" age-row-selected":"")} key={r.id}>
   <strong>{r.name||"Member"} · {r.age}<small>Submitted {when(r.submitted)}{r.decided&&r.state!=="pending"?" · Updated "+when(r.decided):""}</small></strong>
   {actionable?<button type="button" className="age-text-action" disabled={busy} onClick={()=>void act("view",r)}>View document &amp; selfie</button>:<span className="age-row-state">{stateLabel(r.state)}</span>}
  </div>;
 };
 const pager=(total:number,current:number,field:"page"|"historyPage",label:string)=>{
  const pages=Math.max(1,Math.ceil(total/pageSize));if(pages<2)return null;
  return <nav className="age-pager" aria-label={label}><button type="button" disabled={busy||current===0} onClick={()=>setQuery(q=>({...q,[field]:current-1}))}>Previous</button><span>Page {current+1} of {pages}</span><button type="button" disabled={busy||current+1>=pages} onClick={()=>setQuery(q=>({...q,[field]:current+1}))}>Next</button></nav>;
 };
 return <section className="age-queue" aria-label="Private age review queue">
 <header><h2>Age reviews <span>{pendingTotal} pending</span></h2>
 {!item&&<button type="button" disabled={busy} onClick={()=>void act()}>{busy?"Updating…":"Refresh"}</button>}</header>
 {notice&&!item&&<p role="status">{notice}</p>}
 {!item&&<div className="age-alert-setting">
 {url?<><a href={url} target="_blank" rel="noreferrer">Open @EmorvaBot →</a><p>Tap Start in your private chat, then refresh here. This link expires in 10 minutes. Keep it private.</p></>:<><span>{paired?"Telegram alerts on":"Get an alert for each review"}</span>
 <button type="button" disabled={busy} onClick={()=>void act("pair")}>{paired?"Change chat":"Connect Telegram"}</button></>}
 </div>}
 {error&&<p role="alert">{error}</p>}
 {item?<><h3 ref={reviewHeading} tabIndex={-1}>{item.name} · Declared age {item.age}</h3>
 {busy&&!photos&&<p role="status">Opening private photos…</p>}
 {!busy&&(!photos||error)&&<button type="button" onClick={()=>void act("view",item)}>Retry loading photos</button>}
 {photos&&<div className="age-pair">{(["document","selfie"] as const).map(k=><figure key={k}><figcaption>{k==="document"?"Age document":"Selfie"}</figcaption><img alt={k} src={photos[k]} onLoad={()=>setLoaded(n=>({...n,[k]:true}))} onError={()=>{setLoaded(n=>({...n,[k]:false}));setError("Unable to display both photos. Retry loading or request new photos.")}}/></figure>)}</div>}
 {item.age!==item.currentAge?<p>Profile age changed. Request new photos.</p>:<p>Verify only if both photos match and the document confirms the stated age of 18 or older.</p>}
 <button className="age-approve" disabled={busy||!loaded.document||!loaded.selfie||item.age!==item.currentAge} onClick={()=>void act("verify",item)}>Verify</button>
 <button disabled={busy} onClick={()=>void act("retry",item)}>Request new photos</button>
 <button type="button" onClick={close}>Close</button></>:<>
 {query.target&&queueLoaded&&!busy&&!error&&(selected?.id===query.target?<div className="age-notified-review"><p>Review from your notification</p>{reviewRow(selected,true)}</div>:<p role="status">This notification’s review is no longer available. Check the current queue and history below.</p>)}
 <h3>Awaiting review</h3>
 {!pendingTotal&&queueLoaded&&!busy&&!error&&<p>No reviews waiting.</p>}
 {rows.filter(r=>!query.target||r.id!==selected?.id).map(r=>reviewRow(r))}
 {pager(pendingTotal,query.page,"page","Pending age reviews")}
 <details className="age-history" open={pendingTotal===0||!!selected&&selected.state!=="pending"}>
  <summary>Review history · {historyTotal}</summary>
  <p>Completed or closed submissions remain visible here. Private images are never reopened from history.</p>
  {!historyTotal&&queueLoaded&&!busy&&!error&&<p>No review history yet.</p>}
  {history.filter(r=>!query.target||r.id!==selected?.id).map(r=>reviewRow(r))}
  {pager(historyTotal,query.historyPage,"historyPage","Age review history")}
 </details>
 </>}
 </section>
}
