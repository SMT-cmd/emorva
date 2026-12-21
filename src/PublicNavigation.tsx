import {useEffect,useRef,useState} from "react";

const primary=[
 {path:"/discover",name:"Discover"},
 {path:"/how-it-works",name:"How it works"},
 {path:"/safety",name:"Safety"},
 {path:"/crown",name:"Crown"},
 {path:"/creators",name:"For creators"},
 {path:"/about",name:"Our story"},
];
const mobile=[
 {path:"/",name:"Home",icon:"M3 10.5 12 3l9 7.5V21h-6v-7H9v7H3z"},
 {path:"/discover",name:"Discover",icon:"M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm4 6-2.5 5.5L8 16l2.5-5.5Z"},
 {path:"/safety",name:"Safety",icon:"M12 2 4 5v6c0 5 3.4 8.9 8 11 4.6-2.1 8-6 8-11V5zm-3 10 2 2 4-4"},
 {path:"/app",name:"Member space",icon:"M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2"},
];
const groups=[
 {name:"Explore",links:[["/","Home"],["/discover","Discover"],["/how-it-works","How it works"]]},
 {name:"Emorva",links:[["/about","Our story"],["/creators","For creators"],["/app","Member space"]]},
 {name:"Help & legal",links:[["/safety","Safety & reporting"],["/privacy","Privacy"],["/terms","Terms"],["/early-access","Launch updates"]]},
];
function Brand(){
 return <a className="emorva-brand" href="/" aria-label="Emorva home"><img className="ribbon-logo" src="/assets/emorva-mark.png" alt="" width="37" height="37"/><span>emorva<span className="brand-period">.</span></span></a>;
}
export function PublicHeader({path}:{path:string}){
 const [open,setOpen]=useState(false);
 const header=useRef<HTMLElement>(null);
 const toggle=useRef<HTMLButtonElement>(null);
 useEffect(()=>{
  if(!open)return;
  const close=(event:KeyboardEvent)=>{if(event.key==="Escape"){setOpen(false);toggle.current?.focus();}};
  const outside=(event:PointerEvent)=>{if(event.target instanceof Node&&!header.current?.contains(event.target))setOpen(false);};
  const focusOutside=(event:FocusEvent)=>{if(event.target instanceof Node&&!header.current?.contains(event.target))setOpen(false);};
  const desktop=matchMedia("(min-width: 901px)");
  const resize=()=>{if(desktop.matches)setOpen(false);};
  window.addEventListener("keydown",close);
  document.addEventListener("pointerdown",outside);
  document.addEventListener("focusin",focusOutside);
  desktop.addEventListener("change",resize);
  return ()=>{
   window.removeEventListener("keydown",close);
   document.removeEventListener("pointerdown",outside);
   document.removeEventListener("focusin",focusOutside);
   desktop.removeEventListener("change",resize);
  };
 },[open]);
 return <header className="editorial-header public-header" ref={header}>
  <div className="editorial-nav shell">
   <Brand/>
   <button ref={toggle} className="nav-toggle" type="button" aria-expanded={open} aria-controls="emorva-navigation" onClick={()=>setOpen(v=>!v)}>
    {open?<svg aria-hidden="true" viewBox="0 0 24 24"><path d="m6 6 12 12M18 6 6 18"/></svg>:<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16"/></svg>}
    {open?"Close":"Menu"}
   </button>
   <nav className={open?"navigation expanded":"navigation"} aria-label="Primary navigation" id="emorva-navigation">
    {primary.map(({path:href,name})=><a key={href} aria-current={path===href?"page":undefined} href={href} onClick={()=>setOpen(false)}>{name}</a>)}
    <a className="public-menu-only" href="/privacy" aria-current={path==="/privacy"?"page":undefined} onClick={()=>setOpen(false)}>Privacy</a>
    <a className="public-menu-only public-menu-member" href="/app" onClick={()=>setOpen(false)}>Member space</a>
   </nav>
   <a href="/app" className="nav-join public-desktop-entry">Member space</a>
  </div>
 </header>;
}
export function PublicBottomNav({path}:{path:string}){
 return <nav className="public-bottom-nav" aria-label="Quick navigation">{mobile.map(({path:href,name,icon})=><a key={href} href={href} aria-current={path===href?"page":undefined}><svg aria-hidden="true" viewBox="0 0 24 24"><path d={icon}/></svg><span>{name}</span></a>)}</nav>;
}
export function PublicFooter(){
 return <footer className="editorial-footer public-footer"><div className="shell">
  <div className="footer-main"><div><Brand/><p>Where chemistry begins.</p></div>
   <nav className="footer-columns" aria-label="Footer navigation">
    {groups.map(group=><div key={group.name}><span>{group.name}</span>{group.links.map(([href,name])=><a key={href} href={href}>{name}</a>)}</div>)}
   </nav>
  </div>
  <div className="footer-fine"><span>© {new Date().getFullYear()} Emorva</span><span>For adults aged 18 and over.</span></div>
 </div></footer>;
}
