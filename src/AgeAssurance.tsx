import {useEffect,useState,type FormEvent} from "react";
import "./age-declaration.css";

export function isAgeCheckReturn(value:Location|URL=window.location){
 return /^\/app\/?$/.test(value.pathname)&&new URLSearchParams(value.search).get("age-check")==="return";
}
type Review={id:string;age:number;currentAge:number;name:string;submitted:number};
type Result={state?:string;id?:string;items?:Review[];document?:string;selfie?:string;error?:string};
async function api(init:string,body?:object,queue=false):Promise<Result>{
 const r=await fetch("/api/age-assurance"+(queue?"?queue=1":""),{
  method:body?"POST":"GET",cache:"no-store",credentials:"same-origin",
  headers:{"Content-Type":"application/json",...(init?{Authorization:"tma "+init}:{})},
  body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(60000)
 });
 const data:Result=await r.json();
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
export default function AgeAssurance({init,age,onVerified}:{init:string;age:number;onVerified:()=>Promise<boolean>}){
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
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(busy)return;
  const f=new FormData(e.currentTarget);
  setBusy(true);setError("");
  try{
   const document=await photo(f.get("document") as File);
   const selfie=await photo(f.get("selfie") as File);
   await update({action:"submit",age,document,selfie,consent:f.has("accept"),version:"manual-v1"});
  }catch(e){setError(message(e));setBusy(false)}
 }
 return <section className="account-age-declaration" aria-busy={busy}>
 {result.state==="pending"?<>
  <h3>Awaiting review</h3><p>We received both photos. You can continue setting up your private profile. Check back here for the decision.</p>
  <button type="button" className="member-secondary" disabled={busy} onClick={()=>void update({action:"withdraw",id:result.id})}>Withdraw and remove photos</button>
 </>:!result.state||result.state==="passed"?<p>{busy?"Checking your status…":"Refresh to check your status."}</p>:!age?<p>Save your private profile with your age first. You can add photos afterwards.</p>:<>
  <h3>{result.state==="expired"?"Review expired. Send new photos":result.state==="retry"?"Please send clearer photos":"Confirm your age"} · {age}</h3>
  <p>Make sure your face and date of birth match your profile. You may cover your ID number, address and other unrelated details.</p>
  <form onSubmit={submit}>
   <label>Any ID or document showing your age or birth date<input name="document" type="file" accept="image/*" required/></label>
   <label>Take a clear selfie<input name="selfie" type="file" accept="image/*" capture="user" required/></label>
   <label className="account-age-confirmation"><input type="checkbox" required name="accept"/><span>I’m 18 or older and agree to Emorva storing both photos privately for the founder to check my age and compare my face. They won’t appear on my profile. Photos are removed after review or withdrawal, or set to expire after 7 days, whichever comes first.</span></label>
   <button className="member-primary" disabled={busy}>{busy?"Please wait…":"Submit for review"}</button>
  </form>
 </>}
 {error&&<p role="alert">{error}</p>}
 {(error||!result.state||result.state==="pending"||result.state==="passed")&&<button type="button" className="member-secondary" disabled={busy} onClick={()=>void update()}>Refresh status</button>}
 </section>
}

export function AgeQueue(){
 const [rows,setRows]=useState<Review[]>([]),[item,setItem]=useState<Review>(),[photos,setPhotos]=useState<Result>(),[busy,setBusy]=useState(false),[error,setError]=useState(""),[loaded,setLoaded]=useState(0);
 function close(){setItem(undefined);setPhotos(undefined);setLoaded(0)}
 async function act(action="list",row?:Review){
  if(busy)return;
  setBusy(true);setError("");close();
  try{
   if(action==="view"){setItem(row);setPhotos(await api("",{action,id:row?.id}));return}
   if(row)await api("",{action,id:row.id});
   setRows((await api("",undefined,true)).items||[]);
  }catch(e){setError(message(e))}
  finally{setBusy(false)}
 }
 useEffect(()=>{void act()},[]);
 useEffect(()=>{
  if(!photos)return;
  const timer=setTimeout(close,180000);
  const hide=()=>{if(document.hidden)close()};
  document.addEventListener("visibilitychange",hide);
  return ()=>{clearTimeout(timer);document.removeEventListener("visibilitychange",hide)};
 },[photos]);
 return <section className="age-queue">
 <h2>Age reviews · {rows.length}{rows.length===50?"+":""}</h2>
 {error&&<p role="alert">{error}</p>}
 {item?<><h3>{item.name} · Declared age {item.age}</h3>
 {photos&&<div className="age-pair">{(["document","selfie"] as const).map(k=><figure key={k}><figcaption>{k==="document"?"Age document":"Selfie"}</figcaption><img alt={k} src={photos[k]} onLoad={()=>setLoaded(n=>n+1)} onError={()=>setError("Unable to display both photos.")}/></figure>)}</div>}
 {item.age!==item.currentAge?<p>Profile age changed. Request new photos.</p>:<p>Verify only if both photos match and the document confirms the stated age of 18 or older.</p>}
 <button disabled={busy||loaded!==2||item.age!==item.currentAge} onClick={()=>void act("verify",item)}>Verify</button>
 <button disabled={busy} onClick={()=>void act("retry",item)}>Request new photos</button>
 <button disabled={busy} onClick={close}>Close</button></>:<>
 {rows.map(r=><div key={r.id}><strong>{r.name} · {r.age}</strong> <button disabled={busy} onClick={()=>void act("view",r)}>View document &amp; selfie</button></div>)}
 <button disabled={busy} onClick={()=>void act()}>{busy?"Loading…":"Refresh reviews"}</button></>}
 </section>
}
