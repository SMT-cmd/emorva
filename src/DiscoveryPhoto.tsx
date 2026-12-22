import {useEffect,useRef,useState,type FormEvent} from "react";
import "./introduction-media.css";

type State={enabled:boolean;photo?:null|{status:"pending"|"approved"|"rejected"}};
const url="/api/discovery-photo";
const types=new Set(["image/jpeg","image/png","image/webp"]);

async function readPhoto(options?:RequestInit){
 const response=await fetch(url,{cache:"no-store",...options});
 const json=await response.json() as State&{error?:string};
 if(!response.ok)throw new Error(json.error||"Discover photo could not be updated.");
 return json;
}

export function DiscoveryPhoto(){
 const initial=useRef<HTMLInputElement>(null);
 const [state,setState]=useState<State>();
 const [file,setFile]=useState<File>();
 const [consent,setConsent]=useState(false);
 const [error,setError]=useState("");
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState("");
 useEffect(()=>{
  const controller=new AbortController();
  readPhoto({signal:controller.signal}).then(setState).catch(()=>{});
  return ()=>controller.abort();
 },[]);
 if(!state?.enabled)return null;

 async function change(event:FormEvent<HTMLFormElement>,remove=false){
  event.preventDefault();
  if(busy||(!remove&&(!file||!consent)))return;
  if(!remove&&file&&(!types.has(file.type)||!file.size||file.size>4*1024*1024)){
   setError("Choose one JPEG, PNG or WebP photo up to 4 MB.");return;
  }
  setBusy(true);setError("");setMessage("");
  try{
   const body=new FormData();
   if(!remove&&file){body.set("file",file);body.set("consent","show_in_discover");}
   const result=await readPhoto(remove?{method:"DELETE"}:{method:"POST",body});
   setState({enabled:true,photo:result.photo});
   setMessage(remove?"Your photo was removed from Discover.":"Photo submitted for review. It won't appear until approved.");
   setFile(undefined);setConsent(false);
   if(initial.current)initial.current.value="";
  }catch(cause){
   setError(cause instanceof Error?cause.message:"Discover photo could not be updated.");
   await readPhoto().then(setState).catch(()=>{});
  }finally{setBusy(false);}
 }

 return <section className="member-panel">
  <h3>Discover photo</h3>
  <p>Choose one photo that eligible adults can see in Discover after review. Your private introduction photos and videos aren’t shown in Discover.</p>
  {state.photo?<form onSubmit={event=>void change(event,true)}>
   <p>{state.photo.status==="approved"?"Approved. It can be shown when you’re available in Discover.":state.photo.status==="pending"?"Waiting for review. This photo isn’t visible yet.":"Not approved. Remove this photo to choose a replacement."}</p>
   <button className="member-secondary" disabled={busy}>{busy?"Removing…":"Remove Discover photo"}</button>
  </form>:<form onSubmit={event=>void change(event)}>
   <label>Photo (JPEG, PNG or WebP, up to 4 MB)<input ref={initial} type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={event=>setFile(event.currentTarget.files?.[0])}/></label>
   <label><input type="checkbox" checked={consent} disabled={busy} onChange={event=>setConsent(event.currentTarget.checked)}/> Show this photo to eligible members in Discover once it’s approved.</label>
   <button className="member-primary" disabled={busy||!file||!consent}>{busy?"Submitting…":"Submit photo for review"}</button>
  </form>}
  {error&&<p role="alert">{error}</p>}
  {message&&<p role="status">{message}</p>}
 </section>;
}
