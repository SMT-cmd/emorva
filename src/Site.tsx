import {useEffect} from "react";
import {GROUPS} from "../shared/catalog";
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
  {number:"02",title:"How it works",description:"Understand private introductions, mutual choice and the journey.",href:"/how-it-works",name:"See how matching works"},
  {number:"03",title:"For creators",description:"A future space for sharing, expression and community.",href:"/creators",name:"Explore the creator space"},
  {number:"04",title:"Your safety",description:"Learn about privacy, boundaries and thoughtful introductions.",href:"/safety",name:"Read about trust and safety"}
 ];
 return <><section className="home-hero"><Photo kind="hero" className="hero-image" alt="A stylish adult Black couple sharing an affectionate evening together"/><div className="hero-vignette"/><div className="shell hero-content"><div className="hero-text"><div className="hero-overline">A MORE MEANINGFUL WAY TO MEET</div><h1>Where <em>chemistry</em> begins.</h1><p>Something spontaneous. Something lasting. Or simply someone who gets you. Explore a more personal way to make a connection.</p><div className="hero-cta"><a className="button button-rose" href="/app">Open member space</a><a className="underlined-link" href="/discover">Explore connections</a></div><div className="hero-small-note">For adults 18+ <span/> Private by design <span/> Mutual by choice</div></div></div><div className="hero-side-label">EMORVA · AN INTENTIONAL CONNECTION SPACE</div></section>
 <section className="home-actions shell" aria-labelledby="home-actions-heading">
  <div className="home-actions-heading">
   <div><p className="micro-label">CHOOSE YOUR OWN BEGINNING</p><h2 id="home-actions-heading">The next step is <em>yours.</em></h2></div>
   <p>One simple place to begin. Choose where you want to start.</p>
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
  <div className="home-bottom-line"><span>For adults 18+. Built around privacy and mutual choice.</span><a href="/safety">How we keep you safe</a></div>
 </section></>;
}
export default function Site(){
 const path=window.location.pathname.replace(/\/$/,"")||"/";
 const route=(Object.entries(paths).find(([,v])=>v===path)?.[0]||"notFound") as Route|"notFound";
 useEffect(()=>{
  if(path==="/" && window.location.hash==="#join"){window.location.replace("/sign-in/email");return;}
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
