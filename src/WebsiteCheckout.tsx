import {ActionSheet,CompletionDialog,PendingMoment} from "./CompletionDialog";
import {useEffect,useRef,useState} from "react";
import {checkoutWalletLink} from "./CheckoutWalletLink";
import DirectPaymentTestChoice from "./DirectPaymentTestChoice";
import CashWalletSpendTestChoice from "./CashWalletSpendTestChoice";
import {ExperienceError,Notice,readAccountJson,useOnline} from "./ExperienceState";

type Quote={quoteId:string;units:number;balance:number;shortfall:number;unlimited?:boolean;checkoutMode?:"two_payer";role?:"finder"|"available_member";confirmed?:boolean;peerConfirmed?:boolean;expiresAt?:string};
type Receipt={id:string;units:number;chargedAt:string;founderSponsored?:boolean;reversalId?:string};
type ChargeStatus={state:"charged"|"credits_restored"|"needs_review"|"not_charged"|"not_payable";receipt:Receipt|null};
type Settlement={state:"completed"|"credits_restored";receipt:Receipt}|{state:"awaiting_peer"|"awaiting_funds";receipt?:null};
export type ConnectionPaymentScope="legacy"|"same_agent"|"cross_agent"|"unavailable";
export function readConnectionPaymentScope(value:unknown):ConnectionPaymentScope{
 if(!value||typeof value!=="object"||!("scope" in value))return "unavailable";
 const scope=value.scope;
 return scope==="legacy"||scope==="same_agent"||scope==="cross_agent"?scope:"unavailable";
}
function action<T>(body:object){
 return readAccountJson<T>("/api/website-checkout",{
  method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body),
 });
}

export default function WebsiteCheckout({connectionId,completed=false,onSettled}:{
 connectionId:string;completed?:boolean;onSettled?:()=>void;
}){
 const online=useOnline();
 const [quote,setQuote]=useState<Quote|null>(null);
 const [status,setStatus]=useState<ChargeStatus|null>(null);
 const [celebrate,setCelebrate]=useState(false);
 const [busy,setBusy]=useState(false);
 const writeLock=useRef(false);
 const [error,setError]=useState("");
 const [uncertain,setUncertain]=useState(false);
 const [scope,setScope]=useState<ConnectionPaymentScope|null>(null);
 const [scopeFailed,setScopeFailed]=useState(false);
 const [scopeAttempt,setScopeAttempt]=useState(0);
 useEffect(()=>{
  if(completed||!online)return;
  let current=true;
  setScope(null);setScopeFailed(false);
  void action<unknown>({action:"payment_options",connectionId})
   .then(value=>{if(current)setScope(readConnectionPaymentScope(value));})
   .catch(()=>{if(current)setScopeFailed(true);});
  return()=>{current=false;};
 },[connectionId,completed,online,scopeAttempt]);
 const creditsAllowed=scope==="legacy"||scope==="same_agent";
 const directAllowed=scope==="legacy"||scope==="same_agent"||scope==="cross_agent";
 const [directActive,setDirectActive]=useState(false);
 const [directAttempt,setDirectAttempt]=useState(false);
 const [walletActive,setWalletActive]=useState(false);
 const [walletAttempt,setWalletAttempt]=useState(false);
 const [waiting,setWaiting]=useState<"awaiting_peer"|"awaiting_funds"|null>(null);
 async function statusCheck(){
  const latest=await readAccountJson<ChargeStatus>("/api/connection-receipt?id="+encodeURIComponent(connectionId),{cache:"no-store"});
  setStatus(latest);
  setUncertain(false);
  if(latest.state==="charged"||latest.state==="credits_restored")onSettled?.();
  return latest;
 }
 async function check(){
  setBusy(true);setError("");
  try{await statusCheck();}
  catch(error){setError(error instanceof Error?error.message:"Receipt status is unavailable.");}
  finally{setBusy(false);}
 }
 async function review(){
  if(!creditsAllowed)return;
  setBusy(true);setError("");setQuote(null);
  try{setQuote(await action<Quote>({action:"quote",connectionId}));}
  catch(error){
   setError(error instanceof Error?error.message:"The fee quote is unavailable.");
   if(error instanceof ExperienceError&&error.status===409){
    setScopeAttempt(x=>x+1);
    try{await statusCheck();}catch{/* The quote error still explains this result. */}
   }
  }
  finally{setBusy(false);}
 }
 async function settle(){
  if(!creditsAllowed||!quote||quote.shortfall>0||busy||!online||writeLock.current)return;
  writeLock.current=true;setBusy(true);setError("");setQuote(null);
  try{
   const result=await action<Settlement>({action:"settle",connectionId,quoteId:quote.quoteId,confirmed:true});
   if(result.state==="awaiting_peer"||result.state==="awaiting_funds"){
    setWaiting(result.state);
    return;
   }
   setWaiting(null);
   if(!["completed","credits_restored"].includes(result.state)||!result.receipt?.id)throw new Error("The charge result needs a status check.");
   setStatus({state:result.state==="credits_restored"?"credits_restored":"charged",receipt:result.receipt});setCelebrate(true);
   onSettled?.();
  }catch(error){
   if(error instanceof ExperienceError&&error.status===409)setScopeAttempt(x=>x+1);
   setUncertain(true);
   try{
    const latest=await statusCheck();
    if((latest.state==="charged"||latest.state==="credits_restored")&&latest.receipt?.id)setCelebrate(true);
    if(latest.state==="not_charged"||latest.state==="not_payable"){
     setError(error instanceof Error?error.message:"The charge did not complete.");
    }
   }catch{setError("Check the receipt before trying to pay again.");}
  }finally{writeLock.current=false;setBusy(false);}
 }
 const locked=!online||busy;
 if(status?.state==="charged"||status?.state==="credits_restored"){
  const title=status.receipt?.founderSponsored?(status.state==="charged"?"Connection funded by Founder entitlement":"Founder-funded connection reversed"):status.state==="charged"?"Website credits charged":"Website credits restored";
  const detail=status.receipt?.units.toLocaleString()+" credits. Receipt "+status.receipt?.id;
  return <><div className="app-receipt-summary"><strong>{celebrate?"Receipt recorded":title}</strong><p>{detail}</p></div>{!busy&&celebrate&&<CompletionDialog title={title} detail="The receipt is available in your wallet." onDismiss={()=>setCelebrate(false)}/>}</>;
 }
 return <div aria-label="Website connection fee">
  {error&&<Notice kind="error" title="Connection fee" detail={error}/>}
  {status?.state==="needs_review"&&<Notice kind="locked" title="The charge needs review." detail="Check with support before paying again."/>}
  {status?.state==="not_payable"&&<Notice kind="locked" title="This connection is no longer payable."/>}
  {status?.state==="not_charged"&&!waiting&&<p role="status">No credits have been charged.</p>}
  {waiting&&<Notice kind="info" title={waiting==="awaiting_peer"?"Your confirmation is saved.":"The connection is waiting for credits."}
   detail="Neither wallet is charged until both people confirm and both wallets can cover their own fee."/>}
  {(completed||uncertain)&&<button type="button" disabled={locked} onClick={()=>void check()}>{busy?"Checking…":"Check receipt"}</button>}
  {!completed&&!uncertain&&online&&scope===null&&(scopeFailed?
   <Notice kind="error" title="Payment options couldn’t load" detail="No payment was started."
    onRetry={()=>setScopeAttempt(x=>x+1)}/>:
   <p role="status">Checking payment options…</p>)}
  {!completed&&!uncertain&&scope==="unavailable"&&<Notice kind="locked" title="Payment isn’t available for this connection."/>}
  {creditsAllowed&&!directActive&&!directAttempt&&!walletActive&&!walletAttempt&&!completed&&!uncertain&&!quote&&status?.state!=="needs_review"&&status?.state!=="not_payable"&&
   <button type="button" disabled={locked} onClick={()=>void review()}>{busy?"Loading fee…":waiting?"Check connection fee status":"Review connection fee"}</button>}
  {directAllowed&&!completed&&!uncertain&&!quote&&status?.state!=="needs_review"&&status?.state!=="not_payable"&&
    <DirectPaymentTestChoice key={connectionId} connectionId={connectionId} required={scope==="cross_agent"} disabled={locked||walletActive||walletAttempt}
     onActive={setDirectActive} onAttemptStarted={()=>setDirectAttempt(true)}/>}
  {(scope==="legacy"||completed)&&!uncertain&&!quote&&status?.state!=="needs_review"&&status?.state!=="not_payable"&&
   <CashWalletSpendTestChoice key={"wallet-"+connectionId} connectionId={connectionId} completed={completed}
    disabled={locked||directActive||directAttempt} onActive={setWalletActive} onAttemptStarted={()=>setWalletAttempt(true)}/>}
  {busy&&!quote&&<PendingMoment title="Checking connection fee…"/>}
  {creditsAllowed&&quote&&<ActionSheet title="Review connection fee" busy={busy} onDismiss={()=>setQuote(null)}>
   <div className="app-fee-review">
   {quote.checkoutMode==="two_payer"&&<p>{quote.role==="available_member"?"Your fee is 80% because you were available when this person found you.":"Your fee is 100% because you found this person."} Neither wallet is charged unless both people confirm and both have enough credits.</p>}
   <dl className="app-review-summary"><div><dt>Connection fee</dt><dd>{quote.units.toLocaleString()} website credits</dd></div><div><dt>Your balance</dt><dd>{quote.unlimited?"Unlimited (Founder)":quote.balance.toLocaleString()+" credits"}</dd></div></dl>
   <div className="app-sheet-actions">
   {quote.shortfall>0?<p>You need {quote.shortfall.toLocaleString()} more credits. <a href={checkoutWalletLink(connectionId,quote.shortfall)}>Open your website wallet</a>.</p>:<>
    <p>{quote.unlimited?"Your Founder entitlement covers your fee without debiting purchased credits. ":""}Sharing contact details still requires both members’ permission.</p>
    <button className="app-completion-primary" type="button" disabled={locked} onClick={()=>void settle()}>{quote.checkoutMode==="two_payer"?(quote.confirmed?"Check and finish connection":"Confirm "+quote.units.toLocaleString()+"-credit fee"):quote.unlimited?"Confirm connection using Founder credits":"Confirm and spend "+quote.units.toLocaleString()+" credits"}</button>
   </>}
   <button type="button" disabled={locked} onClick={()=>void review()}>Refresh quote</button></div></div>
  </ActionSheet>}
 </div>;
}
