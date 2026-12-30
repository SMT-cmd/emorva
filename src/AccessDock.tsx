import DashboardMenu from "./DashboardMenu";
import "./access-dock.css";

const destinations=[
 {href:"/",label:"Home",path:"M3 11.5 12 4l9 7.5V21h-6v-6H9v6H3z"},
 {href:"/safety",label:"Safety",path:"M12 3l8 3v6c0 4.5-3.5 7.5-8 9-4.5-1.5-8-4.5-8-9V6zM9 12l2 2 4-4"},
 {href:"/privacy",label:"Privacy",path:"M5 11h14v10H5zM8 11V8a4 4 0 0 1 8 0v3m-4 4v2"},
 {href:"/terms",label:"Terms",path:"M6 3h9l3 3v15H6zm2 7h8m-8 4h8m-8 4h4"},
] as const;
export default function AccessDock({homeHref="/app",signedIn=false,agent=false}:{homeHref?:string;signedIn?:boolean;agent?:boolean}={}){
 return <nav className="em-dock" aria-label="App help and navigation">
  {destinations.slice(0,3).map(({href,label,path})=><a href={label==="Home"?homeHref:href} key={href} aria-current={(label==="Home"?homeHref.split(/[?#]/)[0]:href)===(location.pathname.replace(/\/$/,"")||"/")?"page":undefined}>
   <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path}/></svg>
   <span>{label}</span>
  </a>)}<DashboardMenu guest={!signedIn} agent={agent}/>
 </nav>;
}
