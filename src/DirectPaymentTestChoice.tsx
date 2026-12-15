import {useEffect,useRef,useState} from "react";
import {ActionSheet} from "./CompletionDialog";
import {Notice,readAccountJson,useOnline} from "./ExperienceState";

type DirectQuote={
 status:"quoted_test_only";reference:string;currency:"NGN";scope:"local"|"wide";
 baseKobo:number;processingFeeKobo:number;totalKobo:number;expiresAt:number;
};
const REF=/^EMORVA-TEST-[A-Za-z0-9]{16,55}$/;
const source="/api/direct-payment-test";
const positive=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>0;
export function directTestUiAllowed(origin:string,flag:unknown,expectedOrigin:unknown){
 if(flag!=="true"||origin!==expectedOrigin)return false;
 try{const u=new URL(origin);return u.protocol==="https:"&&/^\w[\w-]*\.pages\.dev$/.test(u.hostname)&&
  u.hostname!=="emorva.pages.dev"&&u.origin===origin;}catch{return false}
}
export function parseDirectQuote(raw:unknown,now=Date.now()):DirectQuote|null{
 if(!raw||typeof raw!=="object")return null;
 const x=raw as Partial<DirectQuote>;
 if(x.status!=="quoted_test_only"||!REF.test(x.reference??"")||x.currency!=="NGN"||
   (x.scope!=="local"&&x.scope!=="wide")||!positive(x.baseKobo)||!positive(x.processingFeeKobo)||
   !positive(x.totalKobo)||x.baseKobo+x.processingFeeKobo!==x.totalKobo||
   !positive(x.expiresAt)||x.expiresAt<=now)return null;
 // Allowlist fields; never retain a bank destination or provider payload.
 return {status:x.status,reference:x.reference!,currency:x.currency,scope:x.scope,
  baseKobo:x.baseKobo,processingFeeKobo:x.processingFeeKobo,totalKobo:x.totalKobo,expiresAt:x.expiresAt};
}
export function directTestPreviewRedirect(raw:unknown,reference:string,origin:string):string|null{
 if(typeof raw!=="string"||!REF.test(reference))return null;
 const allowed=source+"?preview="+encodeURIComponent(reference);
 if(raw!==allowed)return null;
 try{const u=new URL(raw,origin);return u.origin===origin&&u.pathname===source?allowed:null;}catch{return null}
}
function ngn(kobo:number){
 return "₦"+(kobo/100).toLocaleString("en-NG",{minimumFractionDigits:2,maximumFractionDigits:2});
}
export function DirectQuoteDetails({quote}:{quote:DirectQuote}){
 return <dl className="app-review-summary">
  <div><dt>Connection fee</dt><dd>{ngn(quote.baseKobo)}</dd></div>
  <div><dt>Processing fee</dt><dd>{ngn(quote.processingFeeKobo)}</dd></div>
  <div><dt>Total</dt><dd>{ngn(quote.totalKobo)}</dd></div>
 </dl>;
}
function ask<T>(body:object){
 return readAccountJson<T>(source,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});
}
export default function DirectPaymentTestChoice({connectionId,disabled,required=false,onActive,onAttemptStarted}:{
 connectionId:string;disabled:boolean;required?:boolean;onActive:(active:boolean)=>void;onAttemptStarted:()=>void;
}){
 const online=useOnline(),[available,setAvailable]=useState(false),[quote,setQuote]=useState<DirectQuote|null>(null);
 const [loading,setLoading]=useState(false),[attemptStarted,setAttemptStarted]=useState(false),[error,setError]=useState("");
 const inFlight=useRef(false);
 const permitted=typeof window!=="undefined"&&directTestUiAllowed(window.location.origin,
  import.meta.env?.VITE_EMORVA_DIRECT_TEST_CHECKOUT,import.meta.env?.VITE_EMORVA_DIRECT_TEST_ORIGIN);
 useEffect(()=>{
  if(!permitted||!online)return;
  let current=true;
  void ask<{available?:boolean;mode?:string}>({action:"capability",connectionId})
   .then(result=>{if(current)setAvailable(result.available===true&&result.mode==="test");}).catch(()=>{});
  return ()=>{current=false;};
 },[connectionId,online,permitted]);
 async function review(){
  if(disabled||!online||inFlight.current)return;
  inFlight.current=true;setLoading(true);setError("");onActive(true);
  try{
   const next=parseDirectQuote(await ask<unknown>({action:"quote",connectionId}));
   if(!next)throw new Error("Could not confirm the full test payment total.");
   setQuote(next);
  }catch(e){
   onActive(false);
   setError(e instanceof Error?e.message:"The test quote is unavailable.");
  }finally{inFlight.current=false;setLoading(false);}
 }
 async function begin(){
  if(!quote||quote.expiresAt<=Date.now()||!online||inFlight.current)return;
  inFlight.current=true;setLoading(true);setError("");setAttemptStarted(true);onAttemptStarted();
  try{
   const result=await ask<{status?:string;redirect?:string;reference?:string}>({action:"begin",connectionId,reference:quote.reference});
   const next=result.status==="initialized_test_only"&&result.reference===quote.reference
    ?directTestPreviewRedirect(result.redirect,quote.reference,window.location.origin):null;
   if(!next)throw new Error("The test payment could not be opened.");
   window.location.assign(next);
  }catch{setError("Check the test payment status before choosing another option.");}
  finally{inFlight.current=false;setLoading(false);}
 }
 if(!permitted||!available)return required?<Notice kind="locked" title="Secure payment is not available yet."
  detail="No credits were charged. You can return to this request later."/>:null;
 return <>
  {!quote&&!attemptStarted&&<button type="button" disabled={disabled||loading||!online} onClick={()=>void review()}>
   {loading?"Checking total…":"Secure payment"}
  </button>}
  {!quote&&error&&<Notice kind="error" title="Secure payment" detail={error}/>}
  {quote&&<ActionSheet title="Review secure payment" busy={loading} onDismiss={()=>{
   if(!attemptStarted){setQuote(null);onActive(false);}
  }}>
   <DirectQuoteDetails quote={quote}/>
   <p>This opens an Emorva test preview. No real money moves, and no contact details are shared.</p>
   {error&&<Notice kind="locked" title="Test payment needs checking" detail={error}/>}
   <button className="app-completion-primary" type="button" disabled={loading||attemptStarted||!online||quote.expiresAt<=Date.now()}
    onClick={()=>void begin()}>{loading?"Opening test preview…":"Confirm total and open test preview"}</button>
  </ActionSheet>}
 </>;
}
