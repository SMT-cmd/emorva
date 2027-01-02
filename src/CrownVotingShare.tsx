import {useId,useRef,useState} from "react";
import {crownSupportMessage,crownWhatsAppShare} from "../shared/crown-sharing";

export default function CrownVotingShare({url,mode}:{url:string;mode:"paid"|"practice"|"closed"}){
 const id=useId();
 const linkField=useRef<HTMLInputElement>(null),messageField=useRef<HTMLTextAreaElement>(null);
 const [notice,setNotice]=useState("");
 const message=crownSupportMessage(url,mode);
 const canShare=typeof navigator.share==="function";
 async function copy(value:string,field:HTMLInputElement|HTMLTextAreaElement|null,description:string){
  try{
   if(!navigator.clipboard?.writeText)throw Error("Clipboard unavailable");
   await navigator.clipboard.writeText(value);
   setNotice(description+" copied.");
  }catch{
   field?.focus();field?.select();
   setNotice("Select and copy the "+description.toLowerCase()+" manually.");
  }
 }
 async function share(){
  try{
   await navigator.share({title:"Emorva Crown",text:message});
  }catch(error){
   if((error as Error).name!=="AbortError")await copy(message,messageField.current,"Message");
  }
 }
 return <div className="cr-voting-share" id="my-voting-link" aria-labelledby={id}>
  <h4 id={id}>My voting link</h4>
  {mode==="paid"?<p>Share your personal voting link with friends. Adults aged 18+ can choose 2 to 1,000 votes per checkout at ₦50 per vote (minimum ₦100). Support is optional; votes count only after verified payment. Paid voting helps support the contest and reduce abusive voting. Voters do not receive a prize.</p>:mode==="practice"?<p>This is a free practice round. No real payments or prizes.</p>:<p>Share your approved contestant page. Paid voting is not currently open; supporters can view your entry.</p>}
  <label>My personal link<input ref={linkField} type="url" readOnly value={url} onFocus={e=>e.currentTarget.select()}/></label>
  <div className="cr-share-actions">
   <button type="button" onClick={()=>void copy(url,linkField.current,"Link")}>Copy link</button>
   <a className="cr-cta" href={crownWhatsAppShare(message)} target="_blank" rel="noopener noreferrer">Share on WhatsApp</a>
   <a className="cr-cta cr-secondary" href={url}>View my contestant page</a>
  </div>
  <label>Ready-to-send message<textarea ref={messageField} readOnly rows={5} value={message} onFocus={e=>e.currentTarget.select()}/></label>
  <div className="cr-share-actions">
   <button type="button" className="cr-secondary" onClick={()=>void copy(message,messageField.current,"Message")}>Copy message</button>
   {canShare&&<button type="button" className="cr-secondary" onClick={()=>void share()}>More share options</button>}
  </div>
  <p role="status" aria-live="polite" className="cr-share-notice">{notice}</p>
 </div>;
}
