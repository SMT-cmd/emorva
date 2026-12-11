import {useState} from "react";
import "./referral-link.css";

const tokenPattern=/^[A-Za-z0-9_-]{3,65}$/;
const officialOrigin="https://emorva.afrinethub.com.ng";
export function referralToken(search:string){
 const values=new URLSearchParams(search).getAll("ref");
 return values.length===1&&tokenPattern.test(values[0])?values[0]:"";
}
export function referralPath(token:string){
 return tokenPattern.test(token)?"/app/credits?ref="+encodeURIComponent(token):"/app/credits";
}
export function referralSignin(token:string){
 return tokenPattern.test(token)?"/sign-in/email?next=referral&ref="+encodeURIComponent(token):"/sign-in/email";
}
export const agentApplicationLink=officialOrigin+"/agents/apply";
export function ReferralLink({token}:{token:string}){
 return tokenPattern.test(token)?<ShareLink href={new URL(referralPath(token),officialOrigin).href} label="Referral link" description="Share this link with someone you’d like to invite to Emorva."/>:null;
}
export function ShareLink({href,label,description}:{href:string;label:string;description:string}){
 const [status,setStatus]=useState("");
 const [show,setShow]=useState(false);
 const name=label.toLowerCase();
 async function copy(){
  try{await navigator.clipboard.writeText(href);setStatus(label+" copied.");}
  catch{setShow(true);setStatus("Copy is unavailable here. Press and hold the link to copy it.");}
 }
 async function share(){
  try{await navigator.share({title:"Emorva · "+label,url:href});}
  catch(error){if(!(error instanceof DOMException)||error.name!=="AbortError")await copy();}
 }
 return <div className="referral-share">
  <div><strong>{label}</strong><p>{description}</p></div>
  <div className="referral-share-actions">
   <button type="button" className="desk-primary" onClick={()=>void copy()}>Copy {name}</button>
   {typeof navigator.share==="function"&&<button type="button" className="referral-secondary" onClick={()=>void share()}>Share {name}</button>}
   <button type="button" className="referral-secondary" onClick={()=>setShow(v=>!v)} aria-expanded={show}>{show?"Hide link":"Show link"}</button>
  </div>
  {show&&<a href={href} className="referral-url" rel="noreferrer">{href}</a>}
  <span role="status">{status}</span>
 </div>;
}
