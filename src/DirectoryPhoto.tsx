import {useEffect,useState} from "react";
import {readAccountJson} from "./ExperienceState";

async function resize(file:File){
 if(!/^image\/(jpeg|png|webp)$/.test(file.type)||file.size>20*1024*1024)throw Error("Choose a JPG, PNG or WebP under 20 MB.");
 const image=await createImageBitmap(file);
 try{
  const canvas=document.createElement("canvas"),scale=Math.min(1,720/Math.max(image.width,image.height));
  canvas.width=Math.round(image.width*scale);canvas.height=Math.round(image.height*scale);
  canvas.getContext("2d")!.drawImage(image,0,0,canvas.width,canvas.height);
  for(const quality of [.86,.7,.5,.35]){
   const src=canvas.toDataURL("image/jpeg",quality);
   if(src.length<260000)return src;
  }
  throw Error("Choose a smaller photo.");
 }finally{image.close()}
}
export default function DirectoryPhoto({init}:{init:string}){
 const [photo,setPhoto]=useState(""),[draft,setDraft]=useState(""),[busy,wait]=useState(true),[note,tell]=useState("");
 const headers={"Content-Type":"application/json",...(init?{Authorization:"tma "+init}:{})};
 useEffect(()=>{
  const c=new AbortController();
  void readAccountJson<{photo:string|null}>("/api/member-portrait",{headers,cache:"no-store",signal:c.signal}).then(r=>{if(!c.signal.aborted)setPhoto(r.photo||"")}).catch(()=>{if(!c.signal.aborted)tell("Couldn’t check your current picture.")}).finally(()=>{if(!c.signal.aborted)wait(false)});
  return ()=>c.abort();
 },[init]);
 async function save(remove=false){
  wait(true);tell("");
  try{
   const r=await readAccountJson<{photo:string|null}>("/api/member-portrait",{headers,method:"POST",body:JSON.stringify(remove?{action:"remove"}:{action:"save",photo:draft,consent:true})});
   setPhoto(r.photo||"");setDraft("");tell(remove?"Profile picture removed.":"Profile picture saved.");
  }catch{tell("Couldn’t save this change. Try again.")}finally{wait(false)}
 }
 return <section className="member-form" aria-label="Private profile picture">
 <h3>Profile picture (optional)</h3>
 <p className="member-note">Only you and our matchmaking team can see this photo. Our team may use it to suggest introductions. You decide whether other members can discover your profile.</p>
 {(draft||photo)&&<img alt="Your profile picture" src={draft||photo} width={100} height={120} style={{objectFit:"cover",borderRadius:12}}/>}
 <label>{photo?"Change picture":"Choose a picture"}<input type="file" style={{maxWidth:"100%"}} disabled={busy} accept="image/jpeg,image/png,image/webp" onChange={async event=>{
  const f=event.target.files?.[0];event.target.value="";if(!f)return;
  wait(true);tell("");setDraft("");try{setDraft(await resize(f))}catch{tell("Choose a readable JPG, PNG or WebP under 20 MB.")}finally{wait(false)}
 }}/></label>
 {draft?<><button type="button" className="member-primary" disabled={busy} onClick={()=>void save()}>Share privately with our team</button><button type="button" className="member-secondary" disabled={busy} onClick={()=>setDraft("")}>Cancel</button></>:photo&&<button type="button" className="member-secondary" disabled={busy} onClick={()=>void save(true)}>Remove picture</button>}
 {note&&<p role="status">{note}</p>}
 </section>;
}
