import {useState} from "react";
type ReviewEntry={
 slug:string;
 display_name:string;
 photo_key:string;
 replacementRequired?:boolean;
 replacementSubmitted?:boolean;
 ageReady?:boolean;
 ageStage?:string;
 ageReviewId?:string;
 eligibility?:"declared"|"required"|"conflict";
 recommendation?:{decision?:string;agent?:string;flagged?:boolean};
};
export function CrownReviewCard({entry:e,photoUrl,busy,practice,onApprove,onDecline}:{entry:ReviewEntry;photoUrl:string;busy:boolean;practice:boolean;onApprove:()=>void;onDecline:()=>void}){
 const [copied,setCopied]=useState(false),[copyFailed,setCopyFailed]=useState(false);
 const ready=!e.replacementRequired&&(practice||e.ageReady===true);
 const ageStage=e.ageStage||(ready?"passed":"unavailable");
 const agePassed=ageStage==="passed"||ageStage==="age_details";
 const eligibilityState=e.eligibility||(ready?"declared":"required");
 const missing=ageStage==="missing"||["expired","withdrawn","retry"].includes(ageStage);
 const ageLabel=ageStage==="age_details"?"Age verified · saved age needs attention":agePassed?"Age verified":ageStage==="pending"?"Age photos received · awaiting review":ageStage==="missing"?"Age check not submitted":missing?"New private age photos needed":ageStage==="eligibility"?"Account clearance needs attention":"Age review status unavailable";
 const eligibility=eligibilityState==="conflict"?"Crown eligibility conflicts with account details":eligibilityState==="required"?"Entrant must confirm women-only Crown eligibility":"Women-only Crown eligibility confirmed";
 async function copy(){try{await navigator.clipboard.writeText(location.origin+"/crown#join-crown");setCopied(true);setCopyFailed(false)}catch{setCopyFailed(true)}}
 return <article id={"review-"+e.slug} className="cr-review" aria-label={"Review "+e.display_name}>
  <div className="cr-review-main">
   {!e.replacementRequired&&<a className="cr-review-photo" href={photoUrl} target="_blank" rel="noopener" aria-label={"Open private portrait for "+e.display_name}><img src={photoUrl} alt={e.display_name}/></a>}
   <div className="cr-review-summary">
    <h4>{e.display_name}</h4>
    {!practice&&<><p className="cr-review-age" data-passed={agePassed}>{ageLabel}</p><p className="cr-review-eligibility" data-passed={eligibilityState==="declared"}>{eligibility}</p></>}
    {e.replacementRequired?<p>Awaiting replacement portrait from the contestant.</p>:<a className="cr-review-link" href={photoUrl} target="_blank" rel="noopener">View full portrait</a>}
   </div>
  </div>
  {e.replacementSubmitted?<p>Replacement received. Review the new portrait before approval.</p>:e.replacementRequired?<p>Send the contestant to their Crown entry to replace the portrait.</p>:e.recommendation&&<p className="cr-review-recommendation">{e.recommendation.flagged?"Flagged · ":""}{e.recommendation.decision?(e.recommendation.agent||"Agent")+" recommends "+(e.recommendation.decision==="approve"?"approval":"decline"):"Awaiting agent recommendation"}. Final decision remains yours.</p>}
  {!practice&&<div className="cr-review-details">
   {ageStage==="pending"?<a className="cr-review-link" href={"/founder#founder-reviews"+(e.ageReviewId?"="+encodeURIComponent(e.ageReviewId):"")}>Open private age review</a>:missing?<><p>The entrant should use the same account to submit their private age check.</p><button type="button" className="cr-review-link" onClick={()=>void copy()}>{copied?"Age check link copied":"Copy private age check link"}</button>{copyFailed&&<a className="cr-review-link" href="/crown#join-crown">Open Crown age check</a>}</>:!agePassed?<a className="cr-review-link" href="/founder#founder-reviews">Check age and account eligibility</a>:null}
   {ageStage==="age_details"&&<p>Confirm the account’s saved adult age before publication.</p>}
   {eligibilityState==="conflict"&&<p>Hold the entry until the account details are corrected and confirmed. Do not determine eligibility from appearance alone.</p>}
   {eligibilityState==="required"&&<p>Ask the entrant to confirm eligibility on their own Crown page.</p>}
   {ready&&<p>Confirm this portrait belongs to the entrant before publishing. If identity evidence conflicts, decline or request clarification instead.</p>}
  </div>}
  <div className="cr-review-actions">
   {!practice&&ready&&<button type="button" disabled={busy} onClick={onApprove}>Approve and publish</button>}
   {!practice&&!ready&&<span className="cr-review-held">Publication on hold</span>}
   <button type="button" className="cr-review-link" disabled={busy} onClick={onDecline}>{practice?"Remove entry":"Decline"}</button>
  </div>
 </article>
}
