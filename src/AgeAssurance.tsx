import {useEffect,useRef,useState,type FormEvent} from "react";
import "./age-declaration.css";

export function isAgeCheckReturn(value:Location|URL=window.location){
 return /^\/app\/?$/.test(value.pathname)&&new URLSearchParams(value.search).get("age-check")==="return";
}
type Review={id:string;age:number;currentAge:number;name:string;submitted:number};
type Result={connected?:boolean;confirmed?:boolean;url?:string;pairPending?:boolean;linked?:boolean;state?:string;id?:string;items?:Review[];document?:string;selfie?:string;error?:string};
async function api(init:string,body?:object,queue=false):Promise<Result>{
 const r=await fetch("/api/age-assurance"+(queue?"?queue=1":""),{
  method:body?"POST":"GET",cache:"no-store",credentials:"same-origin",
  headers:{"Content-Type":"application/json",...(init?{Authorization:"tma "+init}:{})},
  body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(60000)
 });
 const data=await r.json().catch(()=>{throw Error(r.status===401||r.status===403?"Sign in to Emorva in your browser and try again.":"Age review did not return a readable response. Please try again.")}) as Result;
 if(!r.ok)throw Error(data.error||"Please refresh and try again.");
 return data;
}
async function photo(file:File){
 if(!file?.size||file.size>20000000||!/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type))throw Error("Choose a photo under 20 MB. JPG works on most phones.");
 const image=await createImageBitmap(file).catch(()=>{throw Error("Couldn’t open that photo. Try a JPG or PNG.")});
 try{
  if(Math.min(image.width,image.height)<200)throw Error("Choose a larger, clearer photo.");
  const scale=Math.min(1,1600/Math.max(image.width,image.height));
  const canvas=document.createElement("canvas");
  canvas.width=Math.round(image.width*scale);canvas.height=Math.round(image.height*scale);
  const ctx=canvas.getContext("2d");
  if(!ctx)throw Error("Try another browser to prepare your photos.");
  ctx.drawImage(image,0,0,canvas.width,canvas.height);
  for(const q of [.88,.75,.58]){
   const value=canvas.toDataURL("image/jpeg",q);
   if(value.length<=2000000)return value;
  }
  throw Error("Please choose a smaller photo.");
 }finally{image.close()}
}
const message=(e:unknown)=>e instanceof Error?e.message:"Please check your connection.";
function PhotoField({name,title,hint}:{name:string;title:string;hint:string}){
 const [picked,setPicked]=useState(false);
 return <label className="age-photo">
  <span><b>{title}</b><small>{hint}</small></span><strong>{picked?"Change":"Choose"}</strong>
  <input type="file" name={name} accept="image/*" required aria-label={title} onChange={e=>setPicked(!!e.target.files?.length)}/>
  {picked&&<small className="age-ready">Photo selected</small>}
 </label>
}
export default function AgeAssurance({init,age,onVerified,linked}:{linked:boolean;init:string;age:number;onVerified:()=>Promise<boolean>}){
 const [result,setResult]=useState<Result>({}),[busy,setBusy]=useState(false),[error,setError]=useState("");
 async function update(body?:object){
  setBusy(true);setError("");
  try{
   const data=await api(init,body);
   if(!data.state)throw Error("Age review is currently unavailable.");
   setResult(data);
   if(data.state==="passed")await onVerified();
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
    setResult(data);
    if(data.state==="passed")await onVerified();
   }catch{/* Preserve the last confirmed status when offline. */}
  };
  const t=setInterval(poll,45000);
  document.addEventListener("visibilitychange",poll);
  return ()=>{active=false;clearInterval(t);document.removeEventListener("visibilitychange",poll)};
 },[result.state,busy,init]);
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(busy)return;
  const f=new FormData(e.currentTarget);
  setBusy(true);setError("");
  try{
   const document=await photo(f.get("document") as File);
   const selfie=await photo(f.get("selfie") as File);
   await update({action:"submit",telegram:f.has("telegram"),age,document,selfie,consent:f.has("accept"),version:"manual-v1"});
  }catch(e){setError(message(e));setBusy(false)}
 }
 return <section className="account-age-declaration" aria-busy={busy}>
 {result.state==="pending"?<>
  <h3>Awaiting review</h3><p>Both photos arrived. You can leave this screen. Your decision will appear here automatically when you return.</p>
  <details><summary>Need to replace your photos?</summary><p>Withdrawing removes both photos and cancels this review.</p><button type="button" className="member-secondary" disabled={busy} onClick={()=>void update({action:"withdraw",id:result.id})}>Withdraw and remove photos</button></details>
 </>:!result.state||result.state==="passed"?<p>{busy?"Checking your status…":"Refresh to check your status."}</p>:!age?<p>Save your private profile with your age first. You can add photos afterwards.</p>:<>
  <h3>{result.state==="expired"?"Review expired. Send new photos":result.state==="retry"?"Please send clearer photos":"Confirm your age"} · {age}</h3>
  <p>Make sure your face and date of birth match your profile. You may cover your ID number, address and other unrelated details.</p>
  <form onSubmit={submit}>
   <PhotoField name="document" title="1. Age document" hint="Any ID showing your age or date of birth"/>
   <PhotoField name="selfie" title="2. Your selfie" hint="Take or choose a clear photo of your face"/>
   <label className="account-age-confirmation"><input type="checkbox" defaultChecked name="telegram"/><span>Send my decision privately on Telegram.{!linked&&" You can link Telegram after submitting."}</span></label>
   <label className="account-age-confirmation"><input type="checkbox" required name="accept"/><span>I’m 18 or older and agree to Emorva storing both photos privately for the founder to check my age and compare my face. They won’t appear on my profile. Photos are removed after review or withdrawal, or set to expire after 7 days, whichever comes first.</span></label>
   <details><summary>Having trouble with a photo?</summary><p>Choose a JPG or PNG under 20 MB. Use even lighting, keep all four corners in view and avoid glare. You can return later or contact support below. Never send ID photos through chat.</p></details>
   <button className="member-primary" disabled={busy}>{busy?"Please wait…":"Submit for review"}</button>
  </form>
 </>}
 {error&&<p role="alert">{error}</p>}
 {(error||!result.state||result.state==="pending"||result.state==="passed")&&<button type="button" className="member-secondary" disabled={busy} onClick={()=>void update()}>Refresh status</button>}
 </section>
}

export function AgeQueue(){
 const [paired,setPaired]=useState(false),[url,setUrl]=useState(""),[notice,setNotice]=useState("");
 const [rows,setRows]=useState<Review[]>([]),[item,setItem]=useState<Review>(),[photos,setPhotos]=useState<Result>(),[busy,setBusy]=useState(false),[error,setError]=useState(""),[loaded,setLoaded]=useState<{document:boolean;selfie:boolean}>({document:false,selfie:false});
 const requestVersion=useRef(0), reviewHeading=useRef<HTMLHeadingElement>(null);
 function close(){requestVersion.current++;setItem(undefined);setPhotos(undefined);setLoaded({document:false,selfie:false})}
 async function act(action="list",row?:Review){
  if(busy)return;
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
   const data=await api("",undefined,true);
   setRows(data.items||[]);setPaired(!!data.confirmed);
   if(url&&!data.pairPending)setUrl("");
  }catch(e){if(version===requestVersion.current)setError(message(e))}
  finally{setBusy(false)}
 }
 useEffect(()=>{void act();return ()=>{requestVersion.current++}},[]);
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
 return <section className="age-queue">
 <header><h2>Age reviews <span>{rows.length}{rows.length===50?"+":""}</span></h2>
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
 {!rows.length&&!busy&&!error&&<p>No reviews waiting.</p>}
 {rows.map(r=><div className="age-row" key={r.id}><strong>{r.name} · {r.age}<small>{new Date(r.submitted).toLocaleString("en-GB",{timeZone:"Africa/Lagos",dateStyle:"medium",timeStyle:"short"})} WAT</small></strong> <button disabled={busy} onClick={()=>void act("view",r)}>View document &amp; selfie</button></div>)}
 </>}
 </section>
}
