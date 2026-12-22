import {useState} from "react";

export type IntroPermission={confirmIntroduction:true;shareIntroMedia:boolean};

export function IntroSharingConsent({reply,allowMedia,disabled,onShare}:{
 reply:boolean;allowMedia:boolean;disabled:boolean;onShare:(permission:IntroPermission)=>void|Promise<void>;
}){
 const [agreed,setAgreed]=useState(false);
 return <fieldset className="member-intro-consent">
  <legend>What this person can see</legend>
  <label className="member-discovery">
   <input type="checkbox" checked={agreed} disabled={disabled} required onChange={e=>setAgreed(e.target.checked)} />
   <span>I agree to share my display name, age and broad location with this person when I {reply?"show interest back":"send interest"}.{allowMedia?" This includes my selected intro photos and videos if this person accepts Telegram delivery.":""}</span>
  </label>
  <p className="member-note">No contact details are shared now. You both have to agree to connect, choose what to share, and complete payment first.</p>
  <button type="button" className="member-primary" disabled={disabled||!agreed} onClick={()=>{if(agreed&&!disabled){void onShare({confirmIntroduction:true,shareIntroMedia:allowMedia});setAgreed(false);}}}>
   {reply?"I’m interested too":"Show interest"}
  </button>
 </fieldset>;
}
