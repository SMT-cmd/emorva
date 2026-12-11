import {useEffect,useRef,useState,type ReactNode} from "react";
import AccessDock from "./AccessDock";
import {Ambient,AppMissing} from "./AppChrome";
import {AdultBrowsingForm} from "./SiteDiscovery";
import {Join} from "./SiteShared";
import {privacyTopics,termsTopics} from "./LegalTopics";
import {GROUPS,INTENTS} from "../shared/catalog";
import "./mobile-information.css";

type Topic={id:string;heading:string;body:string};
const topics:Record<string,{title:string;intro:string;items:Topic[]}>={
 "/safety":{title:"Safety & support",intro:"Your boundaries, privacy and choices come first.",items:[
  {id:"mutual-approval",heading:"Mutual approval",body:"Both people consent before private contact details are released."},
  {id:"age-assurance",heading:"Age assurance",body:"Emorva is for adults aged 18 and over. Matching requires adult-age assurance. Stronger identity checks are optional where permitted, but proof of adulthood is not."},
  {id:"privacy-controls",heading:"Privacy controls",body:"Choose your visibility, approve your media, and withdraw permission before sharing."},
  {id:"reporting",heading:"Blocking and reporting",body:"Block, report and leave without owing anyone a conversation or meeting. No identity-verification badge guarantees another member’s behaviour or safety. Never send money directly to someone promising intimacy or a meeting."}
 ]},
 "/how-it-works":{title:"How it works",intro:"A private introduction begins with a mutual choice.",items:[
  {id:"profile",heading:"Create a private profile",body:"Set your age, city, boundaries, intentions and which photos others may see. Adult-age assurance is required for matching; enhanced identity verification is an additional trust option."},
  {id:"discover",heading:"Find your kind of person",body:"Choose a category or talk to the Telegram assistant in your own words. Eligible search requests use monthly free search credits."},
  {id:"consent",heading:"See if the feeling is mutual",body:"The other member receives a private request and chooses whether to accept. No unwanted sharing or surprise introductions."},
  {id:"introduction",heading:"Confirm your introduction",body:"An approved paid introduction occurs only after both people agree, payment is verified and both approve the contacts to share. This feature is not yet live."},
  {id:"availability",heading:"Manage availability",body:"Turn on availability when you’d like to appear in searches. It lasts up to 24 hours and you can turn it off sooner."}
 ]},
 "/about":{title:"About Emorva",intro:"A more thoughtful, private way for adults to meet.",items:[
  {id:"our-story",heading:"Our story",body:"Emorva began with a simple question: what if meeting the right kind of person could feel more thoughtful, private and human? Most dating spaces make you scroll endlessly. Traditional introduction channels can leave you waiting for someone else to do the matching. We want to build a place where adults are clear about what they want, and each introduction is a choice made by two people."},
  {id:"values",heading:"Our values",body:"From friendship to a long-term partner, everyone deserves to be met with care and respect. We value honest intentions, real boundaries and a service that earns trust through its behaviour—not through exaggerated promises."}
 ]},
 "/creators":{title:"Creators",intro:"The creator experience is planned for a future release.",items:[
  {id:"creator-space",heading:"Creator space",body:"Our future creator experience will support eligible content, communities and creator earnings—separate from dating, contact exchange and romantic consent."},
  {id:"availability",heading:"Feature availability",body:"The creator platform, paid media, Stars features and payouts are not live yet. We'll share specifics after safety and payment-provider reviews."},
  {id:"community",heading:"Community",body:"Share your approved moments. Build a community around your interests. Discover new voices without pressure to date."}
 ]},
 "/privacy":{title:"Privacy",intro:"Information, choices and account privacy.",items:privacyTopics},
 "/terms":{title:"Terms of use",intro:"The rules and expectations for using Emorva.",items:termsTopics},
};
const more=[
 {href:"/discover",label:"Connection categories"},
 {href:"/how-it-works",label:"How it works"},
 {href:"/safety",label:"Safety & support"},
 {href:"/privacy",label:"Privacy"},
 {href:"/terms",label:"Terms of use"},
 {href:"/about",label:"About Emorva"},
 {href:"/creators",label:"Creators"},
 {href:"/early-access",label:"Launch updates"},
];
const arrow=<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>;
function RowLink({href,children}:{href:string;children:ReactNode}){
 return <a className="app-info-row" href={href}><span>{children}</span>{arrow}</a>;
}
function Frame({title,backHref="/app",backLabel="Home",children}:{title:string;backHref?:string;backLabel?:string;children:ReactNode}){
 const [menu,setMenu]=useState(false);
 const toggle=useRef<HTMLButtonElement>(null);
 useEffect(()=>{document.title=title+" | Emorva";},[title]);
 useEffect(()=>{
  if(!menu)return;
  const onKey=(event:KeyboardEvent)=>{if(event.key==="Escape"){setMenu(false);toggle.current?.focus();}};
  window.addEventListener("keydown",onKey);
  return ()=>window.removeEventListener("keydown",onKey);
 },[menu]);
 return <div className="member-app app-info-screen"><Ambient/>
  <header className="app-info-header">
   <a className="app-info-back" href={backHref} aria-label={"Back to "+backLabel}><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg><span>Back</span></a>
   <a className="app-info-brand" href="/app" aria-label="Emorva home"><img src="/assets/emorva-mark.png" width="28" height="28" alt=""/>emorva.</a>
   <button className="app-info-menu-button" type="button" aria-expanded={menu} aria-controls="app-info-menu" ref={toggle} onClick={()=>setMenu(!menu)}>{menu?"Close":"More"}</button>
  </header>
  {menu&&<nav className="app-info-menu" id="app-info-menu" aria-label="App menu"><RowLink href="/app">Home</RowLink>{more.map(item=><RowLink key={item.href} href={item.href}>{item.label}</RowLink>)}</nav>}
  <main className="app-info-main" id="main"><h1>{title}</h1>{children}</main>
  <AccessDock/>
 </div>;
}
function TopicScreen({path}:{path:string}){
 const page=topics[path];
 const query=new URLSearchParams(location.search);
 const key=query.get("section")||location.hash.slice(1);
 const topic=page.items.find(item=>item.id===key);
 return <Frame title={topic?.heading||page.title} backHref={topic?path:"/app"} backLabel={topic?page.title:"Home"}>
  {topic?<article className="app-info-topic" id={topic.id}><p>{topic.body}</p>
    <RowLink href={path}>All {page.title.toLowerCase()} topics</RowLink>
    {path==="/safety"&&topic.id==="reporting"&&<RowLink href="/app?view=profile&section=support">Open account support</RowLink>}
   </article>:<>
    <p className="app-info-intro">{page.intro}</p>
    <nav className="app-info-list" aria-label={page.title+" topics"}>{page.items.map(item=><RowLink key={item.id} href={path+"?section="+encodeURIComponent(item.id)}>{item.heading}</RowLink>)}</nav>
    {path==="/privacy"&&<RowLink href="/app?view=profile&section=privacy">Manage privacy settings</RowLink>}
    {path==="/safety"&&<><p className="app-info-warning">No identity-verification badge guarantees another member’s safety. Never send money directly to someone promising intimacy or a meeting.</p><RowLink href="/app?view=profile&section=support">Open account support</RowLink><RowLink href="/privacy">Privacy principles</RowLink></>}
    {path==="/how-it-works"&&<RowLink href="/app?view=discover">Open Discover</RowLink>}
    {path==="/creators"&&<RowLink href="/early-access">Get creator updates</RowLink>}
   </>}
 </Frame>;
}
function MobileCatalogue(){
 const query=new URLSearchParams(location.search);
 const group=GROUPS.find(g=>g.id===query.get("group"));
 const intent=group?INTENTS.find(i=>i.group===group.id&&i.id===query.get("intent")):undefined;
 const [adultBrowsing,setAdultBrowsing]=useState(()=>{try{return sessionStorage.getItem("emorva-adult-browsing")==="yes";}catch{return false;}});
 const needsGate=group?.id==="adult"&&!adultBrowsing;
 const heading=useRef<HTMLElement|null>(null);
 const confirm=()=>{try{sessionStorage.setItem("emorva-adult-browsing","yes");}catch{}setAdultBrowsing(true);requestAnimationFrame(()=>heading.current?.focus());};
 const href=group?"/discover?group="+encodeURIComponent(group.id):"/discover";
 return <Frame title={needsGate?"Adults only":intent?.label||group?.label||"Connection categories"} backHref={intent&&!needsGate?href:group?"/discover":"/app"} backLabel={intent&&!needsGate?group!.label:group?"Connection categories":"Home"}>
  {needsGate?<AdultBrowsingForm onConfirm={confirm}/>:intent?<article className="app-info-topic" tabIndex={-1} ref={node=>{heading.current=node;}}><p>{intent.description}</p><p>A connection fee covers the introduction, after both members agree. You’ll see the exact fee before confirming when checkout is available.</p><a className="member-primary app-info-primary" href={"/app?view=discover&intent="+encodeURIComponent(intent.id)}>Open Discover</a><RowLink href={href}>Other options</RowLink></article>:group?<div tabIndex={-1} ref={node=>{heading.current=node;}}><p className="app-info-intro">Choose a connection type.</p><nav className="app-info-list" aria-label="Connection options">{INTENTS.filter(i=>i.group===group.id).map(i=><RowLink key={i.id} href={href+"&intent="+encodeURIComponent(i.id)}>{i.label}</RowLink>)}</nav></div>:<><p className="app-info-intro">Choose the kind of introduction you’re interested in.</p><nav className="app-info-list" aria-label="Connection categories">{GROUPS.map(g=><RowLink key={g.id} href={"/discover?group="+encodeURIComponent(g.id)}>{g.label}</RowLink>)}</nav><a className="member-primary app-info-primary" href="/app?view=discover">Open Discover</a></>}
 </Frame>;
}
export default function MobileInformation({path}:{path:string}){
 if(path==="/discover")return <MobileCatalogue/>;
 if(path==="/early-access")return <Frame title="Launch updates"><p className="app-info-intro">Get email updates about upcoming features. You can use your Emorva account without joining this list.</p><Join dark compact/><RowLink href="/privacy">Privacy</RowLink><RowLink href="/app">Open your account</RowLink></Frame>;
 if(Object.prototype.hasOwnProperty.call(topics,path))return <TopicScreen path={path}/>;
 return <AppMissing/>;
}
