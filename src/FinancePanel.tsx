import {TaskHeading,TaskProgress} from "./TaskJourney";
import {ActionSheet,CompletionDialog,PendingMoment} from "./CompletionDialog";
import {useEffect,useRef,useState,type FormEvent} from "react";
import {FailureNotice,Notice,readAccountJson,useOnline} from "./ExperienceState";
import {Pager} from "./CompactWorkspace";

type Charge={connectionId:string;spendId:string;units:number;chargedAt:string;pairedSpendId?:string;pairedUnits?:number;founderSponsored?:boolean;pairedFounderSponsored?:boolean};
type Exception={connectionId:string;issue:string};
type BuildWaveReview={reference:string;attemptRef:string;amountMinor:number;provider:"kora"|"paystack";verifiedAt:string;reason:"consent_changed"|"release_ineligible"};
type Queue={charges:Charge[];exceptions:Exception[];reversalsEnabled:boolean;buildWaveReview?:BuildWaveReview[]};
const money=(n:number)=>new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN"}).format(n/100);
type Result={state:string;reversal:{id:string;units:number;pairedUnits?:number;restoredUnits?:number;pairedRestoredUnits?:number};replayed:boolean};
const path="/api/finance-operations";
const reasons=[
 ["service_unavailable","The service was unavailable"],
 ["support_dispute","A support dispute was upheld"],
 ["verified_error","A charge error was verified"],
] as const;
const exceptionLabels:Record<string,string>={
 missing_charge:"Completed connection with no charge record",
 charge_state_mismatch:"Charge and connection status do not match",
 reversal_state_mismatch:"Reversal and connection status do not match",
};
const units=(n:number)=>`${n.toLocaleString()} website credits`;
async function readQueue(receipt=""){
 const result=await readAccountJson<Queue>(path+(receipt?"?receipt="+encodeURIComponent(receipt):""),{cache:"no-store"});
 if(!Array.isArray(result.charges)||!Array.isArray(result.exceptions)||typeof result.reversalsEnabled!=="boolean")throw new Error("Emorva could not confirm the Finance queue.");
 return result;
}

export default function FinancePanel({visible=true}:{visible?:boolean}={}){
 const online=useOnline();
 const [queue,setQueue]=useState<Queue|null>(null),[selected,setSelected]=useState<Charge|null>(null);
 const [receipt,setReceipt]=useState(""),[appliedReceipt,setAppliedReceipt]=useState("");
 const [caseRef,setCaseRef]=useState(""),[reason,setReason]=useState(""),[reviewed,setReviewed]=useState(false);
 const [status,setStatus]=useState(""),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true);
 const [failure,setFailure]=useState<unknown>(null),[chargePage,setChargePage]=useState(0),[exceptionPage,setExceptionPage]=useState(0);
 const [reviewStep,setReviewStep]=useState(0);
 const writeLock=useRef(false);
 useEffect(()=>{if(!visible){setStatus("");setSelected(null);setReviewStep(0);setCaseRef("");setReason("");setReviewed(false);}},[visible]);
 const pageSize=4,last=(n:number)=>Math.max(0,Math.ceil(n/pageSize)-1);
 const cPage=Math.min(chargePage,last(queue?.charges.length??0)),ePage=Math.min(exceptionPage,last(queue?.exceptions.length??0));
 const clear=()=>{setSelected(null);setReviewStep(0);setCaseRef("");setReason("");setReviewed(false);};
 useEffect(()=>{
  let active=true;
  void readQueue().then(data=>{if(active)setQueue(data);}).catch((error:unknown)=>{if(active)setFailure(error);}).finally(()=>{if(active)setLoading(false);});
  return ()=>{active=false;};
 },[]);
 async function refresh(value:string){
  if(!online||busy||loading)return;
  setLoading(true);setQueue(null);setStatus("");setFailure(null);setChargePage(0);setExceptionPage(0);clear();
  try{setQueue(await readQueue(value));setAppliedReceipt(value);}
  catch(error){setFailure(error);}
  finally{setLoading(false);}
 }
 async function reverse(event:FormEvent){
  event.preventDefault();
  if(reviewStep!==2||!selected||!caseRef||!reviewed||!reason||busy||loading||!online||writeLock.current)return;
  writeLock.current=true;setBusy(true);setStatus("");setFailure(null);
  try{
   const result=await readAccountJson<Result>(path,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({spendId:selected.spendId,caseRef,reason,reviewed})});
   if(result.state!=="credits_restored"||result.reversal?.units!==selected.units||typeof result.reversal.id!=="string"||!result.reversal.id||(result.reversal.pairedUnits??0)!==(selected.pairedUnits??0))throw new Error("The reversal could not be confirmed. Check the case before trying again.");
   clear();
   const restored=result.reversal.restoredUnits??result.reversal.units;
   const pairedRestored=result.reversal.pairedRestoredUnits??result.reversal.pairedUnits;
   setStatus(restored===0||pairedRestored===0?`Reversal recorded. ${units(restored+(pairedRestored??0))} of purchased credits restored; Founder-sponsored usage creates no refundable balance.`:pairedRestored?`${units(restored)} restored to the finder and ${units(pairedRestored)} to the other member. No bank refund was issued.`:`${units(restored)} restored. No bank refund was issued.`);
   // Remove the resolved row before requesting a fresh server snapshot.
   setQueue(q=>q?{...q,charges:q.charges.filter(x=>x.spendId!==selected.spendId)}:q);
   try{setQueue(await readQueue(appliedReceipt));}catch(error){setQueue(null);setFailure(error);}
  }catch(error){
   setFailure(error);
   // Do not leave a stale review actionable after an uncertain write.
   setQueue(null);clear();
  }finally{writeLock.current=false;setBusy(false);}
 }
 return <section className="desk-panel" aria-labelledby="finance-operations">
  <h2 id="finance-operations">Finance review</h2>
  <p>Review website-credit charges and restore credits when appropriate. A restore closes the paid connection and does not send cash back.</p>
  {visible&&!busy&&status&&<CompletionDialog title="Credit restoration recorded" detail={status} onDismiss={()=>setStatus("")}/>}
  {failure!=null&&<FailureNotice error={failure} onRetry={()=>void refresh(appliedReceipt)} disabled={busy||loading||!online}/>}
  {loading&&<Notice kind="loading" title="Loading Finance cases…"/>}
  {visible&&busy&&<PendingMoment title="Recording credit restore…"/>}
  <form onSubmit={event=>{event.preventDefault();void refresh(receipt.trim());}}>
   <label>Website receipt reference<input value={receipt} onChange={event=>setReceipt(event.target.value)} maxLength={80} autoComplete="off" placeholder="Leave blank for the recent queue"/></label>
   <div className="desk-actions"><button type="submit" disabled={busy||loading||!online}>Find a charge</button><button type="button" disabled={busy||loading||!online} onClick={()=>{setReceipt("");void refresh("");}}>Show recent charges</button></div>
  </form>
  {queue&&<>
   {queue.charges.length===0&&<Notice kind={appliedReceipt?"no-results":"empty"} title={appliedReceipt?"No eligible website charge matches this reference.":"No recent website charges need review."}/>}
   {queue.charges.slice(cPage*pageSize,(cPage+1)*pageSize).map(charge=><article className="desk-entry" key={charge.spendId}>
    <div><strong>{charge.pairedUnits?"Two-member checkout":units(charge.units)}</strong><small>{charge.chargedAt} UTC</small>
     <small>{charge.founderSponsored?"Founder-sponsored · ":""}{charge.pairedUnits?`Finder: ${units(charge.units)} · `:""}Receipt <code style={{overflowWrap:"anywhere"}}>{charge.spendId}</code></small>
     {charge.pairedUnits&&<small>Other member: {units(charge.pairedUnits)}{charge.pairedFounderSponsored?" (Founder-sponsored)":""} · Receipt <code style={{overflowWrap:"anywhere"}}>{charge.pairedSpendId}</code></small>}
    </div>
    {queue.reversalsEnabled&&<div className="desk-actions"><button type="button" disabled={busy||loading||!online} onClick={()=>{clear();setSelected(charge);setStatus("");}}>Review credit restore</button></div>}
   </article>)}
   {<Pager index={cPage} last={last(queue.charges.length)} update={setChargePage} name="Finance charge pages"/>}
   {!queue.reversalsEnabled&&<Notice kind="locked" title="Credit reversals are not enabled."/>}
   {!selected&&queue.buildWaveReview&&<><h3>Build Wave payments needing review</h3>
    <p>These payments were verified after an introduction could no longer be released. Verify each case in Build Wave Finance and follow the approved refund process. This screen cannot send money.</p>
    {queue.buildWaveReview.length===0?<Notice kind="empty" title="No unresolved Build Wave payments in the current queue."/>:
     queue.buildWaveReview.map(item=><article className="desk-entry" key={item.reference}><div>
      <strong>{money(item.amountMinor)} · {item.provider==="kora"?"Kora":"Paystack"}</strong>
      <small>{item.reason==="consent_changed"?"Sharing consent changed":"Introduction no longer eligible"} · {item.verifiedAt} UTC</small>
      <small>Order <code style={{overflowWrap:"anywhere"}}>{item.reference}</code></small>
      <small>Payment <code style={{overflowWrap:"anywhere"}}>{item.attemptRef}</code></small>
     </div></article>)}
   </>}
   {!selected&&<><h3>Reconciliation exceptions</h3>
   {queue.exceptions.length===0?<Notice kind="empty" title="No exceptions in the current queue."/>:queue.exceptions.slice(ePage*pageSize,(ePage+1)*pageSize).map(item=><article className="desk-entry" key={item.connectionId}>
    <div><strong>{exceptionLabels[item.issue]||"Needs reconciliation"}</strong><small>Connection <code style={{overflowWrap:"anywhere"}}>{item.connectionId}</code></small></div>
   </article>)}
   <Pager index={ePage} last={last(queue.exceptions.length)} update={setExceptionPage} name="Finance exception pages"/></>}
  </>}
  {visible&&selected&&!busy&&<ActionSheet title="Review credit restore" onDismiss={clear}>
   <form className="member-form task-form" onSubmit={event=>{event.preventDefault();if(reviewStep===1)setReviewStep(2);else if(reviewStep===2)void reverse(event);}} aria-label="Reviewed credit reversal">
    <TaskProgress current={reviewStep+1} total={3} label="Finance review progress"/>
    <TaskHeading stage={reviewStep} id="finance-review-question">{["Review the request","Record your decision","Confirm credit restore"][reviewStep]}</TaskHeading>
    <div className="task-fields" key={reviewStep}>
     {reviewStep===0&&<>
      <dl className="app-review-summary"><div><dt>{selected.pairedUnits?"Finder’s charge":"Charge"}</dt><dd>{units(selected.units)}{selected.founderSponsored?" · Founder-sponsored":""}</dd></div><div><dt>Receipt</dt><dd>{selected.spendId}</dd></div>{selected.pairedUnits&&<><div><dt>Other member’s charge</dt><dd>{units(selected.pairedUnits)}{selected.pairedFounderSponsored?" · Founder-sponsored":""}</dd></div><div><dt>Other receipt</dt><dd>{selected.pairedSpendId}</dd></div></>}</dl>
      <p>Restoring credits is not a cash refund. Future access to the paid connection will end.{selected.founderSponsored||selected.pairedFounderSponsored?" Founder-sponsored usage is reversed without issuing purchased credits.":""}</p>
     </>}
     {reviewStep===1&&<>
      <label>Internal support case reference<input value={caseRef} onChange={event=>setCaseRef(event.target.value)} required minLength={3} maxLength={80} autoComplete="off" pattern="[A-Za-z0-9_\-]+" placeholder="CASE-12345"/></label>
      <label>Decision reason<select value={reason} onChange={event=>setReason(event.target.value)} required><option value="">Choose a reason</option>{reasons.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
      <p>Only the existing, authorized credit-restore operation is available here.</p>
     </>}
     {reviewStep===2&&<>
      <dl className="app-review-summary"><div><dt>Case</dt><dd>{caseRef}</dd></div><div><dt>Receipt</dt><dd>{selected.spendId}</dd></div><div><dt>Decision</dt><dd>{reasons.find(([value])=>value===reason)?.[1]}</dd></div><div><dt>Charge{selected.pairedUnits?"s":""}</dt><dd>{units(selected.units+(selected.pairedUnits??0))}</dd></div></dl>
      <p>{selected.founderSponsored||selected.pairedFounderSponsored?"Sponsored usage does not create purchased credits. ":""}No bank refund will be issued.</p>
      <label><span><input type="checkbox" checked={reviewed} onChange={event=>setReviewed(event.target.checked)}/> {selected.pairedUnits?"I matched both receipts to the support case and reviewed the combined reversal.":"I matched this exact receipt to the support case and reviewed the decision."}</span></label>
     </>}
    </div>
    <div className="app-sheet-actions">
     {reviewStep===0?<button type="button" className="app-completion-primary" onClick={()=>setReviewStep(1)}>Continue</button>:reviewStep===1?<button type="submit">Review decision</button>:<button type="submit" disabled={!online||!reviewed||!caseRef||!reason||loading}>Confirm credit restore</button>}
     {reviewStep>0&&<button type="button" onClick={()=>{setReviewed(false);setReviewStep(step=>step-1);}}>Back</button>}
    </div>
   </form>
  </ActionSheet>}
 </section>;
}
