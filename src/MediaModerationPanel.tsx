import {useEffect,useState} from "react";

type Item={id:string;type:"photo"|"video";createdAt:string;readyForReview:boolean;ownerEligible:boolean;scope?:"discover"};
type Queue={items:Item[];playbackEnabled:boolean;nextCursor:string|null};
const path="/api/media-moderation";
async function list(after?:string):Promise<Queue|null>{
 const response=await fetch(path+(after?"?after="+encodeURIComponent(after):""));
 if(response.status===404)return null;
 if(!response.ok)throw new Error("Could not load the review queue.");
 return await response.json() as Queue;
}
export default function MediaModerationPanel(){
 const [queue,setQueue]=useState<Queue|null>(null),[selected,setSelected]=useState<Item|null>(null);
 const [note,setNote]=useState(""),[previewReady,setPreviewReady]=useState(false),[reviewed,setReviewed]=useState(false);
 const [reason,setReason]=useState(""),[busy,setBusy]=useState(false);
 const clear=()=>{setSelected(null);setReviewed(false);setPreviewReady(false);setReason("");};
 async function refresh(after?:string){
  setBusy(true);clear();setNote("");
  try{setQueue(await list(after));}
  catch(e){setNote(e instanceof Error?e.message:"Could not load the review queue.");}
  finally{setBusy(false);}
 }
 useEffect(()=>{let live=true;void list().then(q=>{if(live)setQueue(q);}).catch(()=>{if(live)setNote("Could not load the review queue.");});return ()=>{live=false;};},[]);
 if(!queue&&!note)return null;
 async function decide(decision:"approve"|"reject"){
  if(!selected||busy)return;
  setBusy(true);setNote("");
  try{
   const response=await fetch(path,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({id:selected.id,decision,reason,reviewed,discover:selected.scope==="discover"})});
   const result=await response.json() as {error?:string};
   if(!response.ok)throw new Error(result.error||"Could not save the decision.");
   clear();setNote(decision==="approve"?selected.scope==="discover"?"Approved for Discover. Only eligible members can see it when the owner is available.":"Approved. The file remains private until the member gives permission.":"Rejected. The file remains private.");
   try{setQueue(await list());}catch{setNote("Decision saved. Refresh to reload the review queue.");}
  }catch(e){setNote(e instanceof Error?e.message:"Could not save the decision.");}
  finally{setBusy(false);}
 }
 const preview=selected?path+"?preview="+encodeURIComponent(selected.id):"";
 const canPreview=selected?.readyForReview&&queue?.playbackEnabled;
 return <section className="desk-panel" aria-labelledby="review-media">
  <h2 id="review-media">Profile media review</h2>
  <p>Discover photos were separately opted in and can be shown after approval. Private introduction media is never shown in Discover.</p>
  {note&&<p role="status">{note}</p>}
  <div className="desk-actions"><button type="button" disabled={busy} onClick={()=>void refresh()}>Refresh review queue</button>
  {queue?.nextCursor&&<button type="button" disabled={busy} onClick={()=>void refresh(queue.nextCursor??undefined)}>Next page</button>}</div>
  {queue?.items.length===0&&<p>No files awaiting review.</p>}
  {queue?.items.map(item=><article className="desk-entry" key={item.id}>
   <div><strong>{item.scope==="discover"?"Discover photo":item.type==="photo"?"Photo":"Video"}</strong><small>{item.createdAt+" UTC"}</small>
   <small>{!item.ownerEligible?"Adult verification required":item.readyForReview?"File available for private review":"Private file unavailable"}</small></div>
   <button type="button" aria-pressed={selected?.id===item.id} disabled={busy} onClick={()=>{clear();setSelected(item);setNote("");}}>Review item</button>
  </article>)}
  {selected&&<div aria-label="Media review decision">
   <h3>Review selected {selected.type}</h3>
   {canPreview?(selected.type==="photo"?<img src={preview} alt="Private profile photo awaiting review" referrerPolicy="no-referrer" onLoad={()=>setPreviewReady(true)} onError={()=>{setPreviewReady(false);setNote("The private photo could not be opened.");}} style={{display:"block",maxWidth:"100%",maxHeight:"55vh",objectFit:"contain"}}/>:
   <video src={preview} aria-label="Private profile video awaiting review" controls playsInline preload="metadata" onLoadedData={()=>setPreviewReady(true)} onError={()=>{setPreviewReady(false);setNote("The private video could not be opened.");}} style={{display:"block",maxWidth:"100%",maxHeight:"55vh"}}/>):<p>Preview is unavailable. You can reject with a reason, but you can’t approve.</p>}
   {canPreview&&<label><span><input type="checkbox" checked={reviewed} onChange={e=>setReviewed(e.target.checked)} style={{width:"auto",minHeight:0}}/> {selected.scope==="discover"?"I reviewed this photo and it meets the rules for display in Discover.":"I reviewed the file and it meets the profile media rules."}</span></label>}
   <div className="desk-actions">{canPreview&&<button type="button" disabled={busy||!reviewed||!previewReady} onClick={()=>void decide("approve")}>{selected.scope==="discover"?"Approve for Discover":"Approve privately"}</button>}</div>
   <label>Rejection reason<select value={reason} onChange={e=>setReason(e.target.value)}>
    <option value="">Choose a reason</option><option value="policy_violation">Doesn’t meet media rules</option><option value="identity_not_eligible">Adult verification required</option><option value="unavailable">File unavailable</option>
   </select></label>
   <div className="desk-actions"><button type="button" disabled={busy||!reason} onClick={()=>void decide("reject")}>Reject file</button><button type="button" disabled={busy} onClick={clear}>Cancel review</button></div>
  </div>}
 </section>;
}
