import {parseWalletSpendTestQuote,walletSpendTestUiAllowed,type Quote} from "./cash-wallet-spend-test-choice";
import {useEffect,useRef,useState} from "react";
import {ActionSheet} from "./CompletionDialog";
import {Notice,readAccountJson,useOnline} from "./ExperienceState";
const endpoint="/api/cash-wallet-spend-test";
type ReceiptState="recorded_test_only"|"needs_review";
function request<T>(body:object){
 return readAccountJson<T>(endpoint,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});
}
export default function CashWalletSpendTestChoice({connectionId,disabled,completed,onActive,onAttemptStarted}:{
 connectionId:string;disabled:boolean;completed:boolean;onActive:(a:boolean)=>void;onAttemptStarted:()=>void;
}){
 const [available,setAvailable]=useState(false),[receipt,setReceipt]=useState<ReceiptState|null>(null);
 const [quote,setQuote]=useState<Quote|null>(null),[pending,setPending]=useState(false),[attempted,setAttempted]=useState(false);
 const [uncertain,setUncertain]=useState(false),[error,setError]=useState("");
 const guard=useRef(false),online=useOnline();
 const enabled=typeof window!=="undefined"&&walletSpendTestUiAllowed(window.location.origin,
  import.meta.env?.VITE_EMORVA_WALLET_SPEND_TEST_CHECKOUT,import.meta.env?.VITE_EMORVA_WALLET_SPEND_TEST_ORIGIN);
 useEffect(()=>{
  if(!enabled||!online)return;
  let current=true;
  void request<{available?:boolean;mode?:string;receiptStatus?:ReceiptState|null}>({action:"capability",connectionId}).then(r=>{
   if(current&&r.mode==="test"){
    setAvailable(r.available===true);
    if(r.receiptStatus==="recorded_test_only"||r.receiptStatus==="needs_review")setReceipt(r.receiptStatus);
   }
  }).catch(()=>{});
  return ()=>{current=false;};
 },[connectionId,enabled,online]);
 async function review(){
  if(disabled||!online||guard.current)return;
  guard.current=true;setPending(true);onActive(true);setError("");
  try{
   const draft=parseWalletSpendTestQuote(await request({action:"quote",connectionId}));
   if(!draft)throw Error();
   setQuote(draft);
  }catch{onActive(false);setError("A settled test-wallet quote wasn’t available.");}
  finally{guard.current=false;setPending(false);}
 }
 async function settle(){
  if(!quote||guard.current||attempted||!online||quote.expiresMs<=Date.now())return;
  guard.current=true;setPending(true);setAttempted(true);onAttemptStarted();
  try{
   const r=await request<{status?:string;quoteId?:string}>({action:"spend",connectionId,quoteId:quote.quoteId,confirmed:true});
   if(r.quoteId!==quote.quoteId||!(r.status==="recorded_test_only"||r.status==="replayed"))throw Error();
   setReceipt("recorded_test_only");
  }catch{setUncertain(true);setError("Check this test payment before trying another method.");}
  finally{guard.current=false;setPending(false);}
 }
 async function check(){
  if(!quote||guard.current||!online)return;
  guard.current=true;setPending(true);
  try{
   const r=await request<{status?:string;quoteId?:string}>({action:"status",connectionId,quoteId:quote.quoteId});
   if(r.quoteId!==quote.quoteId)throw Error();
   if(r.status==="recorded_test_only"||r.status==="needs_review")setReceipt(r.status);
   else if(r.status==="not_recorded"){setAttempted(false);setUncertain(false);setError("No test payment was recorded. You can retry this wallet quote.");}
   else throw Error();
  }catch{setError("This test payment could not be confirmed yet.");}
  finally{guard.current=false;setPending(false);}
 }
 if(!enabled)return null;
 if(receipt)return <Notice kind={receipt==="needs_review"?"locked":"info"} title={receipt==="needs_review"?
  "Test wallet receipt needs review":"Test wallet receipt recorded"} detail="No real money moved and no contact details were shared."/>;
 if(!available||completed)return null;
 return <>
  {!quote&&<button type="button" disabled={pending||disabled||!online} onClick={()=>void review()}>
   {pending?"Loading test wallet…":"Pay with cash wallet (test)"}
  </button>}
  {!quote&&error&&<Notice kind="error" title="Test wallet" detail={error}/>}
  {quote&&<ActionSheet title="Review test wallet payment" busy={pending} onDismiss={()=>{
    if(!attempted){setQuote(null);onActive(false);}
   }}>
   <dl className="app-review-summary"><div><dt>Total</dt><dd>₦{(quote.totalKobo/100).toLocaleString("en-NG")}</dd></div></dl>
   <p>Uses cleared synthetic wallet funds only. No payout or contact sharing occurs.</p>
   {error&&<Notice kind="locked" title="Test wallet" detail={error}/>}
   {uncertain?<button type="button" disabled={pending||!online} onClick={()=>void check()}>Check test-wallet receipt</button>
    :<button className="app-completion-primary" type="button" disabled={pending||attempted||!online||quote.expiresMs<=Date.now()}
      onClick={()=>void settle()}>Confirm wallet test payment</button>}
  </ActionSheet>}
 </>;
}
