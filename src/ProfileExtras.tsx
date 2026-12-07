import {useEffect,useState,type FormEvent} from "react";
export default function ProfileExtras({init}:{init:string}){
 const [gender,setGender]=useState(""),[state,setState]=useState(""),[message,setMessage]=useState(""),[busy,setBusy]=useState(false),[file,setFile]=useState<File|null>(null);
 const [media,setMedia]=useState<{id:string;media_type:string;moderation_status:string}[]>([]);
 const headers={"authorization":"tma "+init};
 useEffect(()=>{void Promise.all([fetch("/api/demographics",{headers}),fetch("/api/profile-media",{headers})]).then(async([a,b])=>{
  if(a.ok){const d=await a.json() as {gender:string;state:string};setGender(d.gender);setState(d.state)}
  if(b.ok){const d=await b.json() as {media:typeof media};setMedia(d.media)}
 }).catch(()=>setMessage("Unable to load profile extras."))},[init]);
 async function save(e:FormEvent){e.preventDefault();setBusy(true);setMessage("");
  try{const r=await fetch("/api/demographics",{method:"POST",headers:{...headers,"content-type":"application/json"},body:JSON.stringify({gender,state})});
   const d=await r.json() as {error?:string};if(!r.ok)throw Error(d.error||"Unable to save");
   setMessage("Details saved.");}catch(e){setMessage(e instanceof Error?e.message:"Unable to save")}finally{setBusy(false)}
 }
 async function upload(e:FormEvent){e.preventDefault();if(!file)return;setBusy(true);setMessage("");
  try{const data=new FormData();data.set("file",file);const r=await fetch("/api/profile-media",{method:"POST",headers,body:data});
   const d=await r.json() as {error?:string};if(!r.ok)throw Error(d.error||"Upload failed");
   const listing=await fetch("/api/profile-media",{headers});if(listing.ok){const x=await listing.json() as {media:typeof media};setMedia(x.media)}
   setFile(null);setMessage("Upload submitted for moderation.");}catch(e){setMessage(e instanceof Error?e.message:"Upload unavailable")}finally{setBusy(false)}
 }
 return <section className="desk-panel"><h2>Registration details</h2><p>Complete your state and gender details. Location is for matching preferences; your precise address is not requested.</p>
 <form className="desk-form" onSubmit={save}><label>Gender<select required value={gender} onChange={e=>setGender(e.target.value)}><option value="">Select</option><option value="female">Woman</option><option value="male">Man</option><option value="nonbinary">Nonbinary</option><option value="prefer_not_to_say">Prefer not to say</option></select></label>
 <label>State or region<input required value={state} maxLength={70} onChange={e=>setState(e.target.value)} placeholder="Lagos"/></label>
 <button className="desk-primary" disabled={busy}>Save details</button></form>
 <h3>Profile photo or introduction video</h3><p>Uploads are private until moderated. JPEG, PNG, WebP, MP4 or WebM, up to 15 MB. Video hosting requires the configured media bucket.</p>
 <form onSubmit={upload} className="desk-form"><label>Upload media<input type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm" onChange={e=>setFile(e.target.files?.[0]||null)}/></label>
 <button className="desk-primary" type="submit" disabled={!file||busy}>Submit for review</button></form>
 <p role="status">{message}</p>
 {media.map(m=><article className="desk-entry" key={m.id}><strong>{m.media_type}</strong><small>{m.moderation_status}</small></article>)}
 </section>
}