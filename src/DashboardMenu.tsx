import {useRef,useState} from "react";
import {createPortal} from "react-dom";
import "./dashboard-menu.css";

type Link=[string,string];
type Props={founder?:boolean;agent?:boolean;guest?:boolean;embedded?:boolean;logout?:()=>Promise<unknown>};
const profile="/app?view=profile&section=";
const agency="/app/credits?from=agent#";
export default function DashboardMenu({founder,agent,guest,embedded,logout}:Props){
 const sheet=useRef<HTMLDialogElement>(null);
 const [busy,wait]=useState(false),[error,fail]=useState(false);
 const groups:[string,Link[]][]=[];
 if(guest)groups.push(["Welcome",[["Sign in","/sign-in/email"],["Create account","/sign-in/email?mode=signup"],["Emorva Crown","/crown"]]]);
 if(founder)groups.push(["Administration",[
 ["Overview","/founder#founder-today"],["Members","/founder#founder-members"],["Age reviews","/founder#founder-reviews"],
 ["Community Studio","/founder#founder-community"],["WhatsApp group","/founder#founder-whatsapp"],["Setup progress","/founder#founder-progress"],
 ["Agent applications","/founder#founder-applications"],["Agents & payouts","/founder#founder-agents"],["Onboarding links","/founder#founder-links"],["Crown management","/crown?manage=1"],
 ["Pricing","/founder#founder-cash-pricing"],["Staff access","/founder#founder-staff"],["Funding","/founder#founder-funding"],["Fund agents","/founder#founder-stock"],["Member requests","/founder#founder-member-requests"],["History","/founder#founder-issuance"],["My agent workspace","/founder#founder-own-agent"],["Admin account","/founder#founder-account"]
 ]]);
 if(agent||founder)groups.unshift(["Agent",[["My payout account",agency+"agent-payout"],["Agent dashboard",agency+"agent-sharing"],["My members",agency+"agent-members"],["Contact details",agency+"agent-contacts"],["Agent settings",agency+"agent-settings"]]]);
 if(!guest){
 groups.push(["Member",[["Home","/app"],["Discover","/app?view=discover"],["Requests","/app?view=requests"],["My profile",profile+"details"],["Photos & videos",profile+"media"],["Availability",profile+"availability"],["Emorva Crown","/crown"],["Anonymous requests","https://t.me/EmorvaBot?start=requests"]]]);
 if(!agent&&!founder&&!embedded)groups.push(["Agents",[["My agent","/app/credits"],["Agent application","/agents/apply"]]]);
 groups.push(["Account",[["Account settings",profile+"account"],["Age status",profile+"age"],["Telegram",profile+"telegram"],["Notifications",profile+"notifications"],["Privacy",profile+"privacy"],["Install Emorva",profile+"install"],["Help",profile+"support"]]]);
 }
 groups.push(["Information",[["Safety","/safety"],["Privacy policy","/privacy"],["Terms","/terms"]]]);
 async function leave(){
  if(busy)return;
  wait(true);fail(false);
  try{
   if(logout)await logout();
   else{
    const r=await fetch("/api/email-signin",{cache:"no-store"});
    if(!r.ok)throw Error();
    const url=(await r.json() as {signedIn?:boolean}).signedIn?"/api/email-signin":"/api/telegram-web-signin";
    if(!(await fetch(url,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:"logout"})})).ok)throw Error();
   }
   location.replace("/sign-in/email");
  }catch{fail(true);wait(false)}
 }
 return <><button type="button" className="em-menu-trigger" aria-haspopup="dialog" onClick={()=>{sheet.current?.showModal();sheet.current?.scrollTo(0,0)}}>
 <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg><span>Menu</span></button>
 {createPortal(<dialog ref={sheet} className="em-sheet" aria-label="Dashboard menu" onClick={e=>{if(e.target===sheet.current)sheet.current.close()}}>
 <div className="em-sheet-body"><div className="em-sheet-head"><strong>Menu</strong><button type="button" onClick={()=>sheet.current?.close()} aria-label="Close menu">×</button></div>
 {groups.map(([label,items],i)=><details key={label} open={i===0} name="workspace-tools">
 <summary>{label}</summary><nav aria-label={label}>{items.map(([text,href])=><a href={href} key={href} onClick={()=>sheet.current?.close()}>{text}</a>)}</nav></details>)}
 {!guest&&!embedded&&<button className="em-leave" type="button" disabled={busy} onClick={()=>void leave()}>{busy?"Signing out…":"Sign out"}</button>}
 {error&&<p role="alert">Couldn’t sign out. Please try again.</p>}</div>
 </dialog>,document.body)}</>;
}
