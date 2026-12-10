import {useEffect,useState,type FormEvent} from "react";

export async function telegramWeb(action:string,init="",proof?:{code:string;pin:string}){
 const response=await fetch("/api/telegram-web-signin",{method:"POST",headers:{"content-type":"application/json",...(init?{authorization:"tma "+init}:{})},body:JSON.stringify({action,...proof})});
 const payload=await response.json() as {error?:string;code?:string;pin?:string;signedIn?:boolean;workspace?:"member"|"founder"};
 if(!response.ok)throw new Error(payload.error||"Sign-in could not finish.");
 return payload;
}
let handoffCode="";
export function TelegramWebFinish(){
 if(window.location.hash){
  handoffCode=window.location.hash.slice(1);
  history.replaceState(null,"",window.location.pathname);
 }
 const [pin,setPin]=useState(""),[note,setNote]=useState(""),[busy,setBusy]=useState(false);
 const available=/^[0-9a-f]{64}$/.test(handoffCode);
 return <main className="member-app"><section className="member-panel"><h1>Emorva sign-in</h1>
 {available?<form onSubmit={event=>{event.preventDefault();if(busy)return;setBusy(true);void telegramWeb("redeem","",{code:handoffCode,pin:pin.trim().toLowerCase()}).then(({workspace})=>{handoffCode="";window.location.replace(workspace==="founder"?"/founder":"/app");}).catch(e=>{setNote(e.message);setBusy(false);});}}>
 <label>Code shown in your Mini App <input value={pin} onChange={e=>setPin(e.target.value)} required minLength={8} maxLength={8} autoComplete="off" autoCapitalize="none"/></label>
 <p>Use only the code shown in your own Emorva Mini App. Never use a code from someone else.</p><button type="submit" className="member-primary" disabled={busy}>Sign in</button></form>:<p>Open a fresh sign-in link from the Emorva Mini App.</p>}
 <p role="status">{note}</p><a href="https://t.me/EmorvaBot">Open Emorva on Telegram</a></section></main>;
}

function FounderPairing({init,onPaired}:{init:string;onPaired:()=>void}){
 const [enabled,setEnabled]=useState(false),[busy,setBusy]=useState(false);
 const [paired,setPaired]=useState(false),[note,setNote]=useState("");
 useEffect(()=>{
  const controller=new AbortController();
  void fetch("/api/telegram-founder-pairing",{cache:"no-store",signal:controller.signal})
   .then(async response=>response.ok?await response.json() as {enabled?:boolean}:null)
   .then(value=>{if(!controller.signal.aborted)setEnabled(value?.enabled===true);})
   .catch(()=>{});
  return ()=>controller.abort();
 },[]);
 if(!enabled)return null;
 const redeem=async(event:FormEvent<HTMLFormElement>)=>{
  event.preventDefault();
  if(busy||paired)return;
  const form=event.currentTarget;
  const code=String(new FormData(form).get("code")||"").trim();
  form.reset();
  setBusy(true);setNote("");
  try{
   const response=await fetch("/api/telegram-founder-pairing",{
    method:"POST",headers:{"content-type":"application/json","authorization":"tma "+init},body:JSON.stringify({code})
   });
   const result=await response.json() as {paired?:boolean;error?:string};
   if(!response.ok||result.paired!==true)throw new Error(result.error||"Founder pairing could not finish.");
   setPaired(true);onPaired();
   setNote("Founder account paired. Choose Sign in on the website to open your workspace.");
  }catch(error){setNote(error instanceof Error?error.message:"Founder pairing could not finish.");}
  finally{setBusy(false);}
 };
 return <details>
  <summary>Pair a founder account</summary>
  {!paired&&<form className="member-form" onSubmit={event=>void redeem(event)}>
   <p>Use the one-time code sent privately by your deployment operator.</p>
   <label>Founder pairing code <input name="code" type="password" required minLength={71} maxLength={71}
    autoComplete="off" autoCapitalize="none" spellCheck={false}/></label>
   <button type="submit" className="member-secondary" disabled={busy}>{busy?"Pairing…":"Pair this account"}</button>
  </form>}
  <p role="status">{note}</p>
 </details>;
}

export function OpenWebsite({init}:{init:string}){
 const [signin,setSignin]=useState<{url:string;pin:string}|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const prepare=async()=>{
  setBusy(true);setError("");
  try{
   const {code,pin}=await telegramWeb("issue",init);
   if(!code||!/^[0-9a-f]{64}$/.test(code)||!pin||!/^[0-9a-f]{8}$/.test(pin))throw new Error("No sign-in link was returned.");
   setSignin({url:new URL("/sign-in/telegram#"+code,window.location.origin).href,pin});
  }catch(e){setError(e instanceof Error?e.message:"Could not prepare sign-in.");}
  finally{setBusy(false);}
 };
 return <div>{signin&&<><p>Enter <strong>{signin.pin}</strong> on the website within 90 seconds. Don’t share this code.</p><button type="button" className="member-primary" onClick={()=>{
  const web=window.Telegram?.WebApp;
  if(web?.openLink)web.openLink(signin.url);
  else window.open(signin.url,"_blank","noopener,noreferrer");
 }}>Continue securely on the website</button></>}
 <button type="button" className="member-primary" disabled={busy} onClick={()=>void prepare()}>{busy?"Preparing…":signin?"Get a new code":"Sign in on the website"}</button>{error&&<p role="alert">{error}</p>}<FounderPairing init={init} onPaired={()=>setSignin(null)}/></div>;
}
