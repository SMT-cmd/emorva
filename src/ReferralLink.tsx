import {useRef,useState} from "react";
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
export function ReferralLink({token}:{token:string}){
 const link=useRef<HTMLAnchorElement>(null);
 const [status,setStatus]=useState("");
 const [show,setShow]=useState(false);
 if(!tokenPattern.test(token))return null;
 const href=new URL(referralPath(token),officialOrigin).href;
 async function copy(){
  try{await navigator.clipboard.writeText(href);setStatus("Referral link copied.");}
  catch{setShow(true);setStatus("Copy is unavailable here. Press and hold the link to copy it.");}
 }
 return <div className="referral-share">
  <div><strong>Referral link</strong><p>Share this link with someone you’d like to invite to Emorva.</p></div>
  <div className="referral-share-actions">
   <button type="button" className="desk-primary" onClick={()=>void copy()}>Copy referral link</button>
   <button type="button" className="referral-secondary" onClick={()=>setShow(v=>!v)} aria-expanded={show}>{show?"Hide link":"Show link"}</button>
  </div>
  {show&&<a ref={link} href={href} className="referral-url" rel="noreferrer">{href}</a>}
  <span role="status">{status}</span>
 </div>;
}
