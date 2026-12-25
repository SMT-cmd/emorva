import {useEffect,useState} from "react";
import {readAccountJson} from "./ExperienceState";
import {ShareLink} from "./ReferralLink";
import {validPublicAgentSlug} from "../shared/agent-public-slug.js";
type Claim={state:string;slug?:string;origin?:string};
const canonical="https://emorva.afrinethub.com.ng";
export function AgentPublicClaim(){
 const [claim,setClaim]=useState<Claim|null>(null),[slug,setSlug]=useState(""),[consent,setConsent]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState("");
 useEffect(()=>{let alive=true;void readAccountJson<Claim>("/api/agent-public-page").then(v=>{if(alive)setClaim(v)}).catch(()=>{});return()=>{alive=false}},[]);
 async function publish(){
  if(busy||!consent||!validPublicAgentSlug(slug))return;
  setBusy(true);setError("");
  try{setClaim(await readAccountJson<Claim>("/api/agent-public-page",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({slug,consent})}))}
  catch(e){setError(e instanceof Error?e.message:"Could not publish this link.");}finally{setBusy(false)}
 }
 if(!claim||["disabled","unavailable"].includes(claim.state))return null;
 if(claim.state==="ready"&&claim.slug&&validPublicAgentSlug(claim.slug))
  return <ShareLink href={(claim.origin??canonical)+"/"+claim.slug} label="Your public invitation page" description="Share your approved branded invitation. New members choose your agent assignment at signup; existing members cannot be moved automatically."/>;
 return <section className="referral-share"><strong>Create your public invitation page</strong><p>Choose a permanent public page name. We display only the name you choose, not your contact details or member roster.</p>
 <label>Page name<input value={slug} onChange={e=>setSlug(e.target.value)} maxLength={40} autoCapitalize="none" spellCheck={false} placeholder="your-agent-name"/></label>
 <p>{claim.origin??canonical}/{slug||"your-agent-name"}</p>
 <label><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/> I agree to publish this page name and understand the link is permanent.</label>
 {error&&<p role="alert">{error}</p>}<button type="button" className="desk-primary" disabled={busy||!consent||!validPublicAgentSlug(slug)} onClick={()=>void publish()}>{busy?"Publishing…":"Publish public invitation"}</button></section>;
}
export function AgentPublicJoin({slug}:{slug:string}){
 const [state,setState]=useState<string>("loading"),[consent,setConsent]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState("");
 useEffect(()=>{let alive=true;void readAccountJson<{state:string}>("/api/agent-public-join?slug="+encodeURIComponent(slug)).then(v=>{if(alive)setState(v.state)}).catch(()=>{if(alive)setState("unavailable")});return()=>{alive=false}},[slug]);
 const link=async()=>{if(busy||!consent)return;setBusy(true);setError("");try{const result=await readAccountJson<{state:string}>("/api/agent-public-join",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({slug,consent})});setState(result.state)}catch(e){setError(e instanceof Error?e.message:"Unable to link agent.");}finally{setBusy(false)}};
 if(state==="loading")return <p role="status">Checking your agent assignment…</p>;
 if(state==="linked")return <p role="status">Your account is linked to @{slug}.</p>;
 if(state==="already-assigned")return <p>Your existing agent assignment has not changed.</p>;
 if(state!=="unassigned")return <p>This invitation is no longer available.</p>;
 return <div className="referral-share"><p>You do not currently have an agent. You may choose to join @{slug}.</p>
 <label><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/> I agree to link my account to this approved agent.</label>
 {error&&<p role="alert">{error}</p>}<button type="button" className="member-primary" disabled={!consent||busy} onClick={()=>void link()}>{busy?"Linking…":"Link account to this agent"}</button></div>;
}
