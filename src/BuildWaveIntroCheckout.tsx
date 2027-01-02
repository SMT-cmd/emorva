import {useEffect,useState,type FormEvent} from "react";
import {readAccountJson} from "./ExperienceState";

type Quote={amountMinor:number|null;state:string|null;reserved:boolean;reference?:string|null;unavailableReason?:"provider_approval"|"agent_payout"|"eligibility"};
const endpoint="/api/intro-build-wave";
const money=(n:number)=>new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN"}).format(n/100);
const read=(body:object,signal?:AbortSignal)=>readAccountJson<Quote>(endpoint,{
 method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body),signal,cache:"no-store",referrerPolicy:"no-referrer"
});
const labels:Record<string,string>={
 created:"Your payment hasn’t been confirmed yet.",pending:"Waiting for payment confirmation. Don’t pay again.",
 failed:"The provider didn’t complete this payment.",cancelled:"The provider cancelled this payment.",
 success:"Your payment was confirmed.",review:"Payment was received, but the introduction could not be released. Contact Emorva support with your reference. Don’t pay again.",
 refunded:"This payment was refunded. Contact details are no longer available through this payment."
};

export function BuildWaveIntroCheckout({id,completed,onChanged,direct=false}:{id:string;completed:boolean;onChanged:()=>void|Promise<void>;direct?:boolean}){
 const [quote,setQuote]=useState<Quote|null>(null),[checking,check]=useState(false),[busy,setBusy]=useState(false);
 const [email,setEmail]=useState(""),[agree,setAgree]=useState(false),[error,setError]=useState("");
 const [revision,retry]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();
  check(true);setAgree(false);setQuote(null);setError("");
  void read({action:"quote",id},controller.signal)
   .then(next=>{if(!controller.signal.aborted)setQuote(next);})
   .catch(()=>{if(!controller.signal.aborted)setError("Couldn’t check payment availability.");})
   .finally(()=>{if(!controller.signal.aborted)check(false);});
  return ()=>controller.abort();
 },[id,completed,revision]);
 async function start(event:FormEvent){
  event.preventDefault();
  if(!quote?.amountMinor||!agree||busy)return;
  setBusy(true);setError("");
  try{
   const out=await readAccountJson<{checkoutUrl:string}>(endpoint,{
    method:"POST",headers:{"content-type":"application/json"},cache:"no-store",referrerPolicy:"no-referrer",
    body:JSON.stringify({action:"checkout",id,amountMinor:quote.amountMinor,confirmed:true,email})
   });
   const url=new URL(out.checkoutUrl);
   if(direct?url.origin!=="https://checkout.paystack.com"||!/^\/[A-Za-z0-9_-]{4,120}$/.test(url.pathname)||!!url.username||!!url.password||!!url.search||!!url.hash:!/^https:\/\/buildwave\.slttradehub\.trade\/open\/[a-f0-9-]{72}$/.test(out.checkoutUrl))throw new Error();
   window.location.assign(out.checkoutUrl);
  }catch {
   setError("Checkout could not open. Check this payment before trying another way.");
   await onChanged();
  }finally{setBusy(false);}
 }
 async function checkStatus(){
  if(busy)return;
  setBusy(true);setError("");
  try{
   const next=await read({action:"status",id});
   setQuote(current=>({...next,amountMinor:next.state&&["created","failed","cancelled"].includes(next.state)?current?.amountMinor??null:null}));
   await onChanged();
  }catch{setError("Payment status couldn’t be confirmed. Don’t pay again yet.");}
  finally{setBusy(false);}
 }
 if(completed&&!quote?.reserved&&!error)return null;
 return <section className="website-contact-consent" aria-label={direct?"Paystack checkout":"Build Wave checkout"}>
  <h3>Checkout with {direct?"Paystack":"Build Wave"}</h3>
  {checking&&<p role="status">Checking payment availability…</p>}
  {quote?.state&&<p role="status">{labels[quote.state]}</p>}
  {quote?.reference&&<p>Reference: {quote.reference}</p>}
  {quote?.amountMinor&&!completed&&<form className="member-form" onSubmit={event=>void start(event)}>
   <p>Introduction fee: <strong>{money(quote.amountMinor)}</strong></p>
   <label>Receipt email <input type="email" autoComplete="email" required maxLength={254} value={email} onChange={event=>setEmail(event.target.value)}/></label>
   <label><input type="checkbox" required checked={agree} onChange={event=>setAgree(event.target.checked)}/> I confirm this fee and agree to send my receipt email, Emorva display name and order details to {direct?"Paystack":"Build Wave"} for payment.</label>
   <button type="submit" className="member-primary" disabled={busy||!agree}>Checkout with {direct?"Paystack":"Build Wave"}</button>
  </form>}
  {quote?.reserved?<button type="button" className="member-secondary" disabled={busy} onClick={()=>void checkStatus()}>Check payment status</button>:
   !checking&&!completed&&quote?.amountMinor==null&&<><p>{quote?.unavailableReason==="provider_approval"?"Payment is awaiting provider approval. Please do not pay outside Emorva.":quote?.unavailableReason==="agent_payout"?"Agent payout setup is not ready. We are working on this; you do not need to pay elsewhere.":"Payment becomes available after both of you save your sharing choices and this checkout is enabled."}</p>
   <button type="button" className="member-secondary" disabled={busy} onClick={()=>retry(value=>value+1)}>Check availability</button></>}
  {error&&<p role="alert">{error}</p>}
 </section>;
}
