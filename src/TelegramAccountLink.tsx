import {supportUrl} from "../shared/support-contact";
import {useEffect,useRef,useState} from "react";
import {NetworkNotice,Notice,readAccountJson,useOnline} from "./ExperienceState";
import "./members.css";

const endpoint="/api/telegram-account-link";
type Pending={id:string;telegramAccount:string|null;expiresAt:number};
type LinkState={enabled:boolean;linked?:boolean;pending?:Pending|null};
type ActionResult={id?:string;url?:string;linked?:boolean;telegramAccount?:string};

const initData=()=>window.Telegram?.WebApp?.initData||"";

const botLinkEntry=()=>new URLSearchParams(location.search).get("entry")==="telegram-link";

export function hasTelegramAccountLink(){
 const start=new URLSearchParams(initData()).get("start_param");
 return (!!initData()&&botLinkEntry())||!!start&&/^link_[A-Za-z0-9_-]{43}$/.test(start);
}

function linkAction(action:string,fields:object={},init=""){
 return readAccountJson<ActionResult>(endpoint,{
  method:"POST",
  headers:{"content-type":"application/json",...(init?{authorization:"tma "+init}:{})},
  body:JSON.stringify({action,...fields})
 });
}

export function TelegramAccountLinkClaim(){
 const online=useOnline();
 const [account,setAccount]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 useEffect(()=>{
  const url=new URL(window.location.href);
  if(url.searchParams.has("tgWebAppStartParam")){
   url.searchParams.delete("tgWebAppStartParam");
   history.replaceState(history.state,"",url);
  }
  window.Telegram?.WebApp?.ready?.();
 },[]);
 async function claim(){
  setBusy(true);
  setError("");
  try{
   const result=await linkAction(botLinkEntry()?"claimBot":"claim",{},initData());
   if(!result.telegramAccount)throw new Error("The account could not be checked.");
   setAccount(result.telegramAccount);
  }catch(error){setError(error instanceof Error?error.message:"Telegram linking could not finish.");}
  finally{setBusy(false);}
 }
 return <main className="member-app"><NetworkNotice/><section className="member-panel">
  <h1>Link Telegram to Emorva</h1>
  {account?<Notice kind="success" title="Telegram account confirmed" detail={`Return to your original browser tab, check for account ${account}, and approve the link.`}/>:<>
   <p>Continue only if you started a link from your Emorva account in your browser.</p>
   <button type="button" className="member-primary" disabled={busy||!online} onClick={()=>void claim()}>{busy?"Checking…":"Use this Telegram account"}</button>
  </>}
  {error&&<Notice kind="error" title={error} detail="If you already sent the request, check its status in your original browser tab."/>}
 </section></main>;
}

export function TelegramAccountLinkSettings({onLinked}:{onLinked?:()=>Promise<void>}={}){
 const online=useOnline();
 const [state,setState]=useState<LinkState|null>(null),[invitation,setInvitation]=useState<{id:string;url:string}|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState("");
 const [probe,setProbe]=useState(0);
 const actionInFlight=useRef(false),lastRefresh=useRef(0);
 useEffect(()=>{
  if(!online||busy)return;
  let active=true;
  void readAccountJson<LinkState>(endpoint,{cache:"no-store"})
   .then(result=>{if(active){setState(result);if(result.linked||!result.pending||result.pending.telegramAccount)setInvitation(null);}})
   .catch(error=>{if(active)setError(error.message);});
  return ()=>{active=false;};
 },[probe,online,busy]);
 // Telegram opens outside this tab. When the member returns, fetch the signed
 // claim automatically, but still require their explicit approval in this tab.
 const waitingForTelegram=!!state?.pending&&!state.pending.telegramAccount;
 useEffect(()=>{
  if(!waitingForTelegram||busy||!online)return;
  const refresh=()=>{
   const now=Date.now();
   if(document.visibilityState==="visible"&&!actionInFlight.current&&now-lastRefresh.current>=3000){lastRefresh.current=now;setError("");setProbe(n=>n+1);}
  };
  document.addEventListener("visibilitychange",refresh);
  window.addEventListener("focus",refresh);
  window.addEventListener("pageshow",refresh);
  return ()=>{
   document.removeEventListener("visibilitychange",refresh);
   window.removeEventListener("focus",refresh);
   window.removeEventListener("pageshow",refresh);
  };
 },[waitingForTelegram,busy,online]);
 if(state?.enabled===false)return onLinked?<Notice kind="locked" title="Telegram linking isn't available right now." detail="Check again later or contact Emorva support." onRetry={()=>setProbe(n=>n+1)} disabled={!online}/>:null;
 async function act(action:"issue"|"confirm",pending?:Pending){
  if(actionInFlight.current||!online)return;
  actionInFlight.current=true;
  if(action==="issue")setInvitation(null);
  setBusy(true);
  setError("");
  try{
   const result=await linkAction(action,pending?{id:pending.id,telegramAccount:pending.telegramAccount}:{});
   const latest=await readAccountJson<LinkState>(endpoint,{cache:"no-store"});
   if(result.url&&result.id&&latest.pending?.id===result.id&&!latest.pending.telegramAccount&&!latest.linked)setInvitation({id:result.id,url:result.url});
   if(latest.linked||!latest.pending||latest.pending.telegramAccount)setInvitation(null);
   setState(latest);
   if(result.linked&&onLinked)await onLinked();
  }catch(error){setError(error instanceof Error?error.message:"Telegram linking could not finish.");}
  finally{actionInFlight.current=false;setBusy(false);}
 }
 const pending=state?.pending;
 const url=invitation&&pending?.id===invitation.id?invitation.url:"";
 return <div>
  <h3>Telegram account</h3>
  {state?.linked?<><p role="status">Telegram is linked.{!onLinked&&" Open Telegram updates to choose what you receive."}</p>{onLinked&&<button className="member-primary" type="button" disabled={busy||!online} onClick={()=>void onLinked().catch(error=>setError(error instanceof Error?error.message:"Could not open the next step."))}>Continue to photos &amp; videos</button>}</>:state?.enabled?<>
   {pending?.telegramAccount?<><p>Telegram account <strong>{pending.telegramAccount}</strong> requested this link. Approve only if this is the account shown in your Mini App.</p>
    <button type="button" className="member-primary" disabled={busy||!online} onClick={()=>void act("confirm",pending)}>Approve link</button></>:null}
   {url&&pending&&!pending.telegramAccount&&<p><a className="member-primary" href={url} target="_blank" rel="noopener noreferrer">Open Telegram to verify</a></p>}
   {pending&&<button type="button" className="member-secondary" disabled={busy||!online} onClick={()=>{setError("");setProbe(n=>n+1);}}>Check link status</button>}
   <button type="button" className="member-secondary" disabled={busy||!online} onClick={()=>void act("issue")}>{busy?"Working…":pending?"Start a new link":"Link Telegram"}</button>
  </>:!error?<p role="status">Checking Telegram linking…</p>:null}
  {error&&<><Notice kind="error" title={error} disabled={busy||!online} onRetry={()=>{setError("");setProbe(n=>n+1);}}/><p className="member-note"><a href={supportUrl} target="_blank" rel="noopener noreferrer">Need help? Contact Emorva Support</a>.</p></>}
 </div>;
}
