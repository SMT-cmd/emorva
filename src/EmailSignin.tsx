import {NetworkNotice,Notice,readAccountJson,useOnline} from "./ExperienceState";
import {useEffect,useState} from "react";
import "./members.css";

type Mode="login"|"signup"|"confirm"|"recover"|"reset";
const headings:Record<Mode,string>={login:"Sign in with email",signup:"Create your Emorva account",confirm:"Confirm your email",recover:"Reset your password",reset:"Set a new password"};
export async function emailAction(action:Mode|"logout",form?:{email:string;password:string;code:string}){
 return readAccountJson<{signedIn?:boolean;checkEmail?:boolean;passwordUpdated?:boolean}>("/api/email-signin",{
  method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action,...form})
 });
}
export default function EmailSignin(){
 const [enabled,setEnabled]=useState<boolean|null>(null),[probe,setProbe]=useState(0),[unavailable,setUnavailable]=useState(false),[mode,setMode]=useState<Mode>("login"),[email,setEmail]=useState(""),[password,setPassword]=useState(""),[code,setCode]=useState(""),[note,setNote]=useState(""),[busy,setBusy]=useState(false);
 const [signedIn,setSignedIn]=useState(false);
 const [signupEnabled,setSignupEnabled]=useState(false);
 const founder=new URLSearchParams(location.search).get("next")==="founder";
 const destination=founder?"/founder":"/app";
 const online=useOnline();
 useEffect(()=>{let keep=true;setUnavailable(false);setEnabled(null);void readAccountJson<{enabled?:boolean;signedIn?:boolean;signupEnabled?:boolean}>("/api/email-signin")
  .then(v=>{if(keep){setEnabled(v.enabled===true);setSignedIn(v.signedIn===true);setSignupEnabled(v.signupEnabled===true);}})
  .catch(()=>{if(keep){setEnabled(false);setUnavailable(true);}});return ()=>{keep=false;};},[probe]);
 const switchTo=(next:Mode)=>{setMode(next);setNote("");setCode("");setPassword("");};
 const hasPassword=["login","signup","reset"].includes(mode),hasCode=mode==="reset"||mode==="confirm";
 return <main className="member-app"><NetworkNotice/><section className="member-panel experience-enter">
 <h1>{headings[mode]}</h1>
 {enabled===null?<Notice kind="loading" title="Checking email access…"/>:unavailable?<Notice kind="error" title="Email sign-in is temporarily unavailable." detail="Reconnect and try again." onRetry={()=>setProbe(n=>n+1)} disabled={!online}/>:!enabled?<Notice kind="locked" title="Email sign-in isn’t open yet."/>:signedIn?<p><a className="member-primary" href={destination}>{founder?"Continue to founder workspace":"Continue to your account"}</a></p>:<>
 <form className="member-form" onSubmit={event=>{event.preventDefault();if(busy||!online)return;setBusy(true);setNote("");void emailAction(mode,{email,password,code}).then(r=>{
  if(r.signedIn){location.replace(destination);return;}
  if(r.checkEmail){switchTo(mode==="signup"?"confirm":"reset");setNote("If your email is eligible, you’ll receive a six-digit code. Check spam if it doesn’t arrive.");}
  if(r.passwordUpdated){switchTo("login");setNote("Password updated. Sign in with your new password.");}
 }).catch(e=>setNote(e.message)).finally(()=>setBusy(false));}}>
 <label>Email address<input required type="email" value={email} autoComplete="email" maxLength={254} onChange={e=>setEmail(e.target.value)}/></label>
 {hasCode&&<label>Six-digit code<input required value={code} onChange={e=>setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6}/></label>}
 {hasPassword&&<label>{mode==="login"?"Password":"New password"}<input required type="password" minLength={mode==="login"?1:12} maxLength={72} value={password} autoComplete={mode==="login"?"current-password":"new-password"} onChange={e=>setPassword(e.target.value)}/></label>}
 <button type="submit" className="member-primary" disabled={busy||!online}>{headings[mode]}</button>
 </form>
 <p role="status">{note}</p>
 <div>{mode!=="login"&&<button type="button" disabled={busy} onClick={()=>switchTo("login")}>Back to sign in</button>}{mode==="login"&&<>{signupEnabled&&<button type="button" disabled={busy} onClick={()=>switchTo("signup")}>Create an account</button>} <button type="button" disabled={busy} onClick={()=>switchTo("recover")}>Forgot password?</button> <button type="button" disabled={busy} onClick={()=>switchTo("confirm")}>I have a confirmation code</button></>}{mode==="recover"&&<button type="button" disabled={busy} onClick={()=>switchTo("reset")}>I have a reset code</button>}{mode==="reset"&&<button type="button" disabled={busy} onClick={()=>switchTo("recover")}>Request a new code</button>}</div>
 </>}
 <p><a href="https://t.me/EmorvaBot">Open Emorva in Telegram</a></p>
 </section></main>;
}
