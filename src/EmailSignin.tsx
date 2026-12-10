import {useEffect,useState} from "react";
import "./members.css";

type Mode="login"|"signup"|"confirm"|"recover"|"reset";
const headings:Record<Mode,string>={login:"Sign in with email",signup:"Create your Emorva account",confirm:"Confirm your email",recover:"Reset your password",reset:"Set a new password"};
export async function emailAction(action:Mode|"logout",form?:{email:string;password:string;code:string}){
 const r=await fetch("/api/email-signin",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action,...form})});
 const data=await r.json() as {error?:string;signedIn?:boolean;checkEmail?:boolean;passwordUpdated?:boolean};
 if(!r.ok)throw new Error(data.error||"Unable to complete email sign-in.");
 return data;
}
export default function EmailSignin(){
 const [enabled,setEnabled]=useState<boolean|null>(null),[mode,setMode]=useState<Mode>("login"),[email,setEmail]=useState(""),[password,setPassword]=useState(""),[code,setCode]=useState(""),[note,setNote]=useState(""),[busy,setBusy]=useState(false);
 useEffect(()=>{let keep=true;void fetch("/api/email-signin").then(r=>r.json()).then(v=>{if(keep)setEnabled((v as {enabled?:boolean}).enabled===true);}).catch(()=>{if(keep)setEnabled(false);});return ()=>{keep=false;};},[]);
 const switchTo=(next:Mode)=>{setMode(next);setNote("");setCode("");setPassword("");};
 const hasPassword=["login","signup","reset"].includes(mode),hasCode=mode==="reset"||mode==="confirm";
 return <main className="member-app"><section className="member-panel">
 <h1>{headings[mode]}</h1>
 {enabled===null?<p>Checking email access…</p>:!enabled?<p>Email sign-in isn’t open yet.</p>:<>
 <form className="member-form" onSubmit={event=>{event.preventDefault();if(busy)return;setBusy(true);setNote("");void emailAction(mode,{email,password,code}).then(r=>{
  if(r.signedIn){location.replace("/app");return;}
  if(r.checkEmail){switchTo(mode==="signup"?"confirm":"reset");setNote("If your email is eligible, you’ll receive a six-digit code. Check spam if it doesn’t arrive.");}
  if(r.passwordUpdated){switchTo("login");setNote("Password updated. Sign in with your new password.");}
 }).catch(e=>setNote(e.message)).finally(()=>setBusy(false));}}>
 <label>Email address<input required type="email" value={email} autoComplete="email" maxLength={254} onChange={e=>setEmail(e.target.value)}/></label>
 {hasCode&&<label>Six-digit code<input required value={code} onChange={e=>setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6}/></label>}
 {hasPassword&&<label>{mode==="login"?"Password":"New password"}<input required type="password" minLength={mode==="login"?1:12} maxLength={72} value={password} autoComplete={mode==="login"?"current-password":"new-password"} onChange={e=>setPassword(e.target.value)}/></label>}
 <button type="submit" className="member-primary" disabled={busy}>{headings[mode]}</button>
 </form>
 <p role="status">{note}</p>
 <div>{mode!=="login"&&<button type="button" onClick={()=>switchTo("login")}>Back to sign in</button>}{mode==="login"&&<><button type="button" onClick={()=>switchTo("signup")}>Create an account</button> <button type="button" onClick={()=>switchTo("recover")}>Forgot password?</button> <button type="button" onClick={()=>switchTo("confirm")}>I have a confirmation code</button></>}</div>
 </>}
 <p><a href="https://t.me/EmorvaBot">Open Emorva in Telegram</a></p>
 </section></main>;
}
