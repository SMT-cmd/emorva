import {useEffect} from "react";

import {Photo} from "./SiteShared";
import {PublicHeader,PublicFooter,PublicBottomNav} from "./PublicNavigation";
import {Discover} from "./SiteDiscovery";
import {EarlyAccess,NotFound,How,Safety,Creators,About,Legal} from "./SiteInformation";
import "./site.css";

type Route="home"|"discover"|"how"|"safety"|"creators"|"about"|"privacy"|"terms"|"early";
const paths:Record<Route,string>={home:"/",discover:"/discover",how:"/how-it-works",safety:"/safety",creators:"/creators",about:"/about",privacy:"/privacy",terms:"/terms",early:"/early-access"};
function Home(){
 const pathways=[
  {number:"01",title:"Find your people",description:"Discover friendship, dating and the connections that feel right.",href:"/discover",name:"Discover connections"},
  {number:"02",title:"How it works",description:"See how a mutual interest becomes an introduction.",href:"/how-it-works",name:"See how matching works"},
  {number:"03",title:"Emorva Crown",description:"Meet the contestants and vote for your favourite.",href:"/crown",name:"Explore Emorva Crown"},
  {number:"04",title:"Your safety",description:"Choose what to share and when.",href:"/safety",name:"Read about trust and safety"}
 ];
 return <><section className="home-hero"><Photo kind="hero" className="hero-image" alt="A stylish adult Black couple sharing an affectionate evening together"/><div className="hero-vignette"/><div className="shell hero-content"><div className="hero-text"><div className="hero-overline">EMORVA · 18+</div><h1>Where <em>chemistry</em> begins.</h1><p>A new friend, a first date, perhaps something lasting.</p><div className="hero-cta"><a className="button button-rose" href="/app">Get started</a><a className="underlined-link" href="/discover">Explore connections</a></div></div></div></section>
 <section className="home-actions shell" aria-labelledby="home-actions-heading">
  <div className="home-actions-heading">
   <div><h2 id="home-actions-heading">The next step is <em>yours.</em></h2></div>

  </div>

  <div className="home-actions-grid">
   {pathways.map(p=><a className="home-action-card" href={p.href} key={p.href} aria-label={p.name}>
    <span className="home-action-number">{p.number}</span>
    <div><h3>{p.title}</h3><p>{p.description}</p></div>
   </a>)}
  </div>
  <div className="home-bottom-line"><span>Contact details stay private until you both agree.</span><a href="/safety">How we keep you safe</a></div>
 </section></>;
}
export default function Site(){
 const path=window.location.pathname.replace(/\/$/,"")||"/";
 const route=(["/website","/index","/index.html"].includes(path)?"home":Object.entries(paths).find(([,v])=>v===path)?.[0]||"notFound") as Route|"notFound";
 useEffect(()=>{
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
 return <div className={"emorva-site"+(route==="early"?"":" with-public-bottom-nav")}>
  <a className="skip-to" href="#main">Skip to content</a>
  <PublicHeader path={path}/>
  <main id="main">
   {route==="home"?<Home/>:
    route==="discover"?<Discover/>:
    route==="how"?<How/>:
    route==="safety"?<Safety/>:
    route==="creators"?<Creators/>:
    route==="about"?<About/>:
    route==="early"?<EarlyAccess/>:
    route==="privacy"||route==="terms"?<Legal privacy={route==="privacy"}/>:
    <NotFound memberPath={path.startsWith("/app/")}/>}
  </main>
  <PublicFooter/>
  {route!=="early"&&<PublicBottomNav path={path}/>}
 </div>;
}
