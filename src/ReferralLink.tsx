import {useState} from "react";
import "./referral-link.css";

const tokenPattern=/^[A-Za-z0-9_-]{3,65}$/;
const officialOrigin="https://emorva.afrinethub.com.ng";
export function agentOnboardingToken(search:string){
 const query=new URLSearchParams(search),values=[...query.getAll("join"),...query.getAll("ref")];
 return values.length===1&&tokenPattern.test(values[0])?values[0]:"";
}
export function agentOnboardingSignin(token:string){
 return tokenPattern.test(token)?"/sign-in/email?join="+encodeURIComponent(token):"/sign-in/email";
}
// Preserve previously shared credit/onboarding links.
export const referralToken=agentOnboardingToken;
export const referralSignin=agentOnboardingSignin;
export const agentApplicationLink=officialOrigin+"/agents/apply";
export function ReferralLink({token}:{token:string}){
 return tokenPattern.test(token)?<ShareLink href={new URL(agentOnboardingSignin(token),officialOrigin).href} label="Member onboarding link" description="New members who sign up through this link are assigned to you automatically."/>:null;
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
