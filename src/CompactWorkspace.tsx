import {useEffect,useState,type MouseEvent} from "react";

const symbols={
 home:"M3 11l9-8 9 8v9H15v-6H9v6H3z",
 people:"M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m11-14a4 4 0 1 1-8 0 4 4 0 0 1 8 0m9 14v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75",
 wallet:"M3 7h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 7l12-3v3m2 6h2",
 receipt:"M6 3h12v18l-3-2-3 2-3-2-3 2V3zm3 5h6m-6 4h6m-6 4h4",
 share:"M12 16V3m-5 5 5-5 5 5M5 13v7h14v-7",
 shield:"M12 3l8 3v6c0 4.5-3.5 7.5-8 9-4.5-1.5-8-4.5-8-9V6zM9 12l2 2 4-4",
 image:"M3 4h18v16H3zm0 12 5-5 4 4 3-3 6 6M16 8h.01",
 help:"M21 11.5a9 9 0 1 1-17 4L3 21l5.5-1A9 9 0 0 1 21 11.5zM8 11h8m-8 4h5",
} as const;
export type WorkspaceLink={id:string;label:string;icon:keyof typeof symbols;href?:string};

/** Local-only section routing. Unknown fragments (including checkout context)
 * keep their original value and select the default screen. */
export function useWorkspacePage(items:WorkspaceLink[],fallback:string){
 const fromLocation=()=>window.location.hash.startsWith("#connection=")&&typeof window.history.state?.emorvaCreditPane==="string"?"#"+window.history.state.emorvaCreditPane:window.location.hash;
 const [hash,setHash]=useState(fromLocation);
 useEffect(()=>{
  const read=()=>setHash(fromLocation());
  window.addEventListener("hashchange",read);
  window.addEventListener("popstate",read);
  return ()=>{window.removeEventListener("hashchange",read);window.removeEventListener("popstate",read);};
 },[]);
 const active=items.find(item=>"#"+item.id===hash)?.id??fallback;
 const navigate=(event:MouseEvent<HTMLAnchorElement>,id:string)=>{
  if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
  event.preventDefault();
  const next="#"+id;
  if(fromLocation()!==next){
   // In a checkout return, keep the connection reference in the current
   // history entry. In-screen options do not overwrite that context on reload.
   const carriesConnection=window.location.hash.startsWith("#connection=");
   if(carriesConnection)window.history.pushState({emorvaCreditPane:id},"");
   else window.history.pushState(null,"",next);
  }
  setHash(next);
  requestAnimationFrame(()=>{
   const panel=document.getElementById(id);
   panel?.focus({preventScroll:true});
   window.scrollTo({top:0,behavior:"instant"});
  });
 };
 return {active,navigate};
}

export function CompactDock({items,name,active,navigate,menu}:{menu?:import("react").ReactNode;items:WorkspaceLink[];name:string;active:string;navigate:(event:MouseEvent<HTMLAnchorElement>,id:string)=>void}){
 return <nav className={menu?"em-dock":"credits-jump compact-task-dock"} aria-label={name}>
  {items.map(({id,label,icon,href})=><a key={id} href={href??("#"+id)} aria-current={active===id?"page":undefined} aria-controls={href?undefined:id} onClick={href?undefined:event=>navigate(event,id)}>
   <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={symbols[icon]}/></svg>{label}
  </a>)}{menu}
 </nav>;
}
export function Pager({index,last,update,name}:{index:number;last:number;update:(index:number)=>void;name:string}){
 if(!last)return null;
 return <div className="compact-pager" role="group" aria-label={name}>
  <button type="button" onClick={()=>update(index-1)} disabled={index===0}>Previous</button>
  <span role="status">Page {index+1} of {last+1}</span>
  <button type="button" onClick={()=>update(index+1)} disabled={index===last}>Next</button>
 </div>;
}
