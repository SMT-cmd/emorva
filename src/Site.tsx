import {useEffect,useState} from "react";
import {GROUPS} from "../shared/catalog";
import {Photo,Join,EarlyAccessNudge} from "./SiteShared";
import {Discover} from "./SiteDiscovery";
import {EarlyAccess,NotFound,How,Safety,Creators,About,Legal} from "./SiteInformation";
import "./site.css";

type Route="home"|"discover"|"how"|"safety"|"creators"|"about"|"privacy"|"terms"|"early";
const paths:Record<Route,string>={home:"/",discover:"/discover",how:"/how-it-works",safety:"/safety",creators:"/creators",about:"/about",privacy:"/privacy",terms:"/terms",early:"/early-access"};
const labels:Partial<Record<Route,string>>={home:"Home",discover:"Discover",how:"How it works",safety:"Safety",creators:"For creators",about:"Our story"};
function Brand({light=false}:{light?:boolean}){return <a className={"emorva-brand"+(light?" light":"")} href="/" aria-label="Emorva — home"><img className="ribbon-logo" src="/assets/emorva-mark.png" alt="" width="37" height="37"/><span>emorva<span className="brand-period">.</span></span></a>}
function Header({route}:{route:Route|"notFound"}){const [open,setOpen]=useState(false);return <header className="editorial-header"><div className="editorial-nav shell"><Brand/><nav className={open?"navigation expanded":"navigation"} aria-label="Primary navigation" id="emorva-navigation">{(["discover","how","safety","creators","about"] as Route[]).map(p=><a key={p} aria-current={route===p?"page":undefined} href={paths[p]} onClick={()=>setOpen(false)}>{labels[p]}</a>)}<a className="mobile-nav-only" href="/app" onClick={()=>setOpen(false)}>Member space</a><a className="mobile-nav-only mobile-nav-cta" href="/early-access" onClick={()=>setOpen(false)}>Join early access</a></nav><div className="header-actions"><a href="/app" className="nav-enter">Member space</a><a className="nav-join" href="/early-access">Get early access</a><button className="nav-toggle" type="button" aria-label={open?"Close menu":"Open menu"} aria-expanded={open} aria-controls="emorva-navigation" onClick={()=>setOpen(v=>!v)}><span/><span/></button></div></div></header>}
function Footer(){return <footer className="editorial-footer"><div className="shell"><div className="footer-main"><div><Brand light/><p>An intentional space for friendship, attraction and the connections that matter.</p></div><div className="footer-columns"><div><span>Explore</span><a href="/discover">Connections</a><a href="/how-it-works">How it works</a><a href="/creators">Creators</a></div><div><span>Emorva</span><a href="/about">Our story</a><a href="/safety">Trust & safety</a><a href="/early-access">Early access</a></div><div><span>Information</span><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/app">Member space</a></div></div></div><div className="footer-fine"><span>© {new Date().getFullYear()} Emorva. Where chemistry begins.</span><span>Designed for adults 18+. In development.</span></div></div></footer>}
function Home(){
 const pathways=[
  {number:"01",title:"Find your people",description:"Discover friendship, dating and the connections that feel right.",href:"/discover",name:"Discover connections"},
  {number:"02",title:"How it works",description:"Understand private introductions, mutual choice and the journey.",href:"/how-it-works",name:"See how matching works"},
  {number:"03",title:"For creators",description:"A future space for sharing, expression and community.",href:"/creators",name:"Explore the creator space"},
  {number:"04",title:"Your safety",description:"Learn about privacy, boundaries and thoughtful introductions.",href:"/safety",name:"Read about trust and safety"}
 ];
 return <><section className="home-hero"><Photo kind="hero" className="hero-image" alt="A stylish adult Black couple sharing an affectionate evening together"/><div className="hero-vignette"/><div className="shell hero-content"><div className="hero-text"><div className="hero-overline">A MORE MEANINGFUL WAY TO MEET</div><h1>Where <em>chemistry</em> begins.</h1><p>Something spontaneous. Something lasting. Or simply someone who gets you. Explore a more personal way to make a connection.</p><div className="hero-cta"><a className="button button-rose" href="/early-access">Join early access</a><a className="underlined-link" href="/discover">Explore connections</a></div><div className="hero-small-note">For adults 18+ <span/> Private by design <span/> Mutual by choice</div></div></div><div className="hero-side-label">EMORVA · AN INTENTIONAL CONNECTION SPACE</div></section>
 <section className="home-actions shell" aria-labelledby="home-actions-heading">
  <div className="home-actions-heading">
   <div><p className="micro-label">CHOOSE YOUR OWN BEGINNING</p><h2 id="home-actions-heading">The next step is <em>yours.</em></h2></div>
   <p>One simple place to begin. Go straight to what interests you—no endless scrolling.</p>
  </div>
  <nav className="home-category-links" aria-label="All connection categories">
   {GROUPS.map(g=><a key={g.id} href={`/discover?group=${g.id}`} className="home-category-link"><span>{g.label}</span></a>)}
  </nav>
  <div className="home-actions-grid">
   {pathways.map(p=><a className="home-action-card" href={p.href} key={p.href} aria-label={p.name}>
    <span className="home-action-number">{p.number}</span>
    <div><h3>{p.title}</h3><p>{p.description}</p></div>
   </a>)}
  </div>
  <div className="home-bottom-line"><span>For adults 18+. Built around privacy and mutual choice.</span><a href="/early-access">Get early access</a></div>
 </section></>;
}
export default function Site(){
 const path=window.location.pathname.replace(/\/$/,"")||"/";
 const route=(Object.entries(paths).find(([,v])=>v===path)?.[0]||"notFound") as Route|"notFound";
 useEffect(()=>{
  if(path==="/" && window.location.hash==="#join"){window.location.replace("/early-access");return;}
  const titles:Record<Route|"notFound",string>={
   home:"Emorva — Where chemistry begins",
   discover:"Discover Connections | Emorva",
   how:"How It Works | Emorva",
   safety:"Trust & Safety | Emorva",
   creators:"For Creators | Emorva",
   about:"Our Story | Emorva",
   privacy:"Privacy | Emorva",
   terms:"Terms | Emorva",
   early:"Join Early Access | Emorva",
   notFound:"Page Not Found | Emorva"
  };
  document.title=titles[route];
 },[route,path]);
 return <div className="emorva-site">
  <a className="skip-to" href="#main">Skip to content</a>
  <Header route={route}/>
  <main id="main">
   {route==="home"?<Home/>:
    route==="discover"?<Discover/>:
    route==="how"?<How/>:
    route==="safety"?<Safety/>:
    route==="creators"?<Creators/>:
    route==="about"?<About/>:
    route==="early"?<EarlyAccess/>:
    route==="privacy"||route==="terms"?<Legal privacy={route==="privacy"}/>:
    <NotFound/>}
  </main>
  <Footer/>
 </div>;
}
