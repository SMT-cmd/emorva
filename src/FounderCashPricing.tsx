import {useEffect,useState,useRef,type FormEvent} from "react";
import {readAccountJson} from "./ExperienceState";
type Draft={id:string,intents:string[],sameTotalMinor:number,sameAgentMinor:number,crossTotalMinor:number,crossRequesterMinor:number,crossRecipientMinor:number,createdAt:string};
type Selection={actionId:string;versionId:string;selectedAt:string};
type State={categories:{id:string,label:string}[],versions:Draft[],externallySelectedVersion:string|null;directSelection?:Selection|null;directSelectionEnabled?:boolean;manualCollectionApproved?:boolean};
const names=["Same-agent customer total","Same-agent agent share","Cross-agent customer total","Cross-agent requester-agent share","Cross-agent recipient-agent share"] as const;
const naira=(minor:number)=>new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN"}).format(minor/100);
function kobo(s:string){if(!/^\d{1,8}(\.\d{1,2})?$/.test(s.trim()))return null;const [a,b=""]=s.trim().split(".");const n=Number(a)*100+Number(b.padEnd(2,"0"));return Number.isSafeInteger(n)&&n>0&&n<=1000000000?n:null;}
export default function FounderCashPricing(){
 const [data,setData]=useState<State|null>(null),[selected,choose]=useState<string[]>([]),[inputs,setInputs]=useState<string[]>(names.map(()=>""));
 const [note,setNote]=useState("Checking draft availability…"),[saving,setSaving]=useState(false),[retry,setRetry]=useState(0);
 const pending=useRef<{id:string,input:string}|null>(null),selectionPending=useRef<{id:string,input:string}|null>(null),lock=useRef(false);
 useEffect(()=>{const c=new AbortController();readAccountJson<State>("/api/founder-cash-pricing",{signal:c.signal,cache:"no-store"}).then(v=>{setData(v);setNote("");}).catch(e=>{if(!c.signal.aborted)setNote(e instanceof Error?e.message:"Unable to load drafts.");});return ()=>c.abort();},[retry]);
 const nums=inputs.map(kobo);
 const valid=selected.length>0&&nums.every(x=>x!==null)&&nums[1]!<nums[0]!&&nums[2]!>=nums[0]!&&nums[3]!+nums[4]!<nums[2]!;
 const show=(n:number|null)=>n===null?"—":naira(n);
 const sameGross=nums[0]===null||nums[1]===null?null:nums[0]-nums[1];
 const crossGross=nums[2]===null||nums[3]===null||nums[4]===null?null:nums[2]-nums[3]-nums[4];
 async function submit(e:FormEvent){
  e.preventDefault();if(!valid||lock.current)return;
  const [sameTotalMinor,sameAgentMinor,crossTotalMinor,crossRequesterMinor,crossRecipientMinor]=nums as number[];
  const draft={intents:[...selected].sort(),sameTotalMinor,sameAgentMinor,crossTotalMinor,crossRequesterMinor,crossRecipientMinor};
  const input=JSON.stringify(draft);
  if(!pending.current||pending.current.input!==input)pending.current={id:crypto.randomUUID(),input};
  lock.current=true;setSaving(true);setNote("");
  try{
   const r=await readAccountJson<{version:Draft,activated:boolean}>("/api/founder-cash-pricing",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:"saveDraft",id:pending.current.id,...draft})});
   if(r.activated!==false)throw Error("The draft could not be confirmed.");
   setData(v=>v?{...v,versions:[r.version,...v.versions.filter(x=>x.id!==r.version.id)].slice(0,20)}:v);
   setNote("Draft saved. No prices or checkout activation have changed.");pending.current=null;
  }catch(e){setNote(e instanceof Error?e.message:"Draft not confirmed. Retry the same details.");}finally{lock.current=false;setSaving(false);}
 }
 async function selectVersion(v:Draft){
  if(!data?.directSelectionEnabled||lock.current||v.crossTotalMinor-v.sameTotalMinor!==200000)return;
  const expectedPrior=data.directSelection?.actionId??null;
  if(!window.confirm(`Apply these prices to new eligible direct connections? Same agent ${naira(v.sameTotalMinor)}; outside agent ${naira(v.crossTotalMinor)}. Agent and platform allocations are shown on this version. Existing checkout orders keep their original price. Automatic split requires verified subaccounts. A separately approved manual collection route, when enabled, creates agent payables instead.`))return;
  const input=JSON.stringify({versionId:v.id,expectedPrior});
  if(!selectionPending.current||selectionPending.current.input!==input)selectionPending.current={id:crypto.randomUUID(),input};
  lock.current=true;setSaving(true);setNote("");
  try{
   const result=await readAccountJson<{selection:Selection,current:Selection|null,version:Draft}>("/api/founder-cash-pricing",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:"selectDirectPrice",actionId:selectionPending.current.id,versionId:v.id,expectedPrior,confirmSelection:true})});
   if(result.selection?.versionId!==v.id||!result.current)throw Error("Price selection could not be confirmed. Refresh before retrying.");
   setData(previous=>previous?{...previous,directSelection:result.current}:previous);selectionPending.current=null;
   setNote(result.current.versionId===v.id?"Selected for new direct connections. Automatic split requires verified agent payout accounts; manual collection is separately gated.":"A newer price has been selected. Review the current version.");
  }catch(e){setNote(e instanceof Error?e.message:"Price selection not confirmed. Refresh before retrying.");}finally{lock.current=false;setSaving(false);}
 }
 return <section className="desk-panel" aria-labelledby="cash-pricing-title">
  <h2 id="cash-pricing-title">Cash pricing drafts · NGN</h2>
  <p>Separate from credit-unit prices and public guide prices. One requester pays after mutual consent; the other member is not charged. Searching is never charged by these rules.</p>
  <p>Saving creates an immutable draft, not a live price. {data?.directSelectionEnabled?"Select an exact version below for new direct connections. Automatic split requires verified agent payout accounts. Outside-agent connections must add ₦2,000.":"Provider review and independently matched settlement rules are required before checkout can be offered."}</p>
  {data?.directSelectionEnabled&&<p>{data.manualCollectionApproved?"Manual collection is approved and enabled for the exact fallback prices: ₦5,000 same-network; ₦7,000 cross-network. If a verified payout binding is missing, Emorva collects once and records agent payables. Other eligibility checks still apply.":"Manual collection is disabled until separately approved by the owner and Paystack. Without verified payout bindings, checkout remains unavailable."}</p>}
  {note&&<p role="status">{note}</p>}
  {!data?<button type="button" onClick={()=>setRetry(x=>x+1)}>Check drafts</button>:<>
   <form onSubmit={submit}>
    <fieldset><legend>Categories included in this draft</legend>{data.categories.map(c=><label key={c.id}><input type="checkbox" disabled={saving} checked={selected.includes(c.id)} onChange={e=>choose(v=>e.target.checked?[...v,c.id]:v.filter(x=>x!==c.id))}/>{c.label}</label>)}</fieldset>
    <fieldset><legend>Enter exact amounts in naira</legend>{names.map((label,i)=><label key={label}>{label}<input required disabled={saving} inputMode="decimal" value={inputs[i]} onChange={e=>setInputs(v=>v.map((x,j)=>i===j?e.target.value:x))}/></label>)}</fieldset>
    <dl><dt>Same-agent platform gross</dt><dd>{show(sameGross)}</dd><dt>Cross-agent platform gross</dt><dd>{show(crossGross)}</dd><dt>Cross-agent surcharge over same-agent total</dt><dd>{show(nums[0]===null||nums[2]===null?null:nums[2]-nums[0])}</dd></dl>
    <p>Gross allocations exclude provider fees and refunds. Actual agent payout is not verified by a successful customer payment.</p>
    <button type="submit" disabled={!valid||saving}>{saving?"Saving draft…":"Save new pricing draft"}</button>
   </form>
   <h3>Version history</h3>
   {data.versions.length===0?<p>No drafts saved.</p>:data.versions.map(v=><article key={v.id}><h4>{v.createdAt} · {v.id===data.directSelection?.versionId?"Selected for direct connections":v.id===data.externallySelectedVersion?"Externally selected for review":"Draft"}</h4>
    <p>Same: {naira(v.sameTotalMinor)} total · {naira(v.sameAgentMinor)} agent · {naira(v.sameTotalMinor-v.sameAgentMinor)} gross platform.</p>
    <p>Cross: {naira(v.crossTotalMinor)} total · {naira(v.crossRequesterMinor)} requester-agent · {naira(v.crossRecipientMinor)} recipient-agent · {naira(v.crossTotalMinor-v.crossRequesterMinor-v.crossRecipientMinor)} gross platform.</p><p>{v.intents.map(i=>data.categories.find(c=>c.id===i)?.label||i).join(", ")}</p><small>Version: {v.id}</small> <button type="button" disabled={saving} onClick={()=>{choose([...v.intents]);setInputs([v.sameTotalMinor,v.sameAgentMinor,v.crossTotalMinor,v.crossRequesterMinor,v.crossRecipientMinor].map(n=>(n/100).toFixed(2)));pending.current=null;setNote("Copied to an editable new draft; the saved version is unchanged.");}}>Use as new draft</button>{data.directSelectionEnabled&&v.id!==data.directSelection?.versionId&&<button type="button" disabled={saving||v.crossTotalMinor-v.sameTotalMinor!==200000} onClick={()=>void selectVersion(v)}>Select for direct connections</button>}
   </article>)}
  </>}
 </section>;
}
