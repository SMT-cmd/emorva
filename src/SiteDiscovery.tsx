import {useEffect,useState} from "react";
import {GROUPS,INTENTS,type GroupId} from "../shared/catalog";
import {price,PageIntro,EarlyAccessNudge} from "./SiteShared";
const groupIcons:Record<GroupId,string>={social:"01",dating:"02",adult:"03",activities:"04",creators:"05"};
export function Discover(){
 const [adultBrowsing,setAdultBrowsing]=useState(()=>{
   try{return window.sessionStorage.getItem("emorva-adult-browsing")==="yes";}catch{return false;}
 });
 function confirmAdultBrowsing(){
   try{window.sessionStorage.setItem("emorva-adult-browsing","yes");}catch{}
   setAdultBrowsing(true);
 }

 const from=new URLSearchParams(window.location.search).get("group");
 const valid=GROUPS.some(x=>x.id===from);
 const [group,setGroup]=useState<GroupId>(valid?from as GroupId:"dating");
 const [selected,setSelected]=useState<string|null>(null);
 useEffect(()=>{
   const syncGroup=()=>{
     const value=new URLSearchParams(window.location.search).get("group");
     setGroup(GROUPS.some(g=>g.id===value)?value as GroupId:"dating");
     setSelected(null);
   };
   window.addEventListener("popstate",syncGroup);
   return ()=>window.removeEventListener("popstate",syncGroup);
 },[]);
 const active=GROUPS.find(x=>x.id===group)!;
 const showOptions=group!=="adult"||adultBrowsing;
 const items=showOptions?INTENTS.filter(i=>i.group===group):[];
 const intent=INTENTS.find(i=>i.id===selected);
 function selectGroup(id:GroupId){
   setGroup(id);
   setSelected(null);
   window.history.pushState({group:id},"",`/discover?group=${id}`);
 }
 return <>
  <PageIntro eyebrow="FIND YOUR KIND OF CHEMISTRY" title={<>Every connection has <em>its own story.</em></>} desc="Explore all five connection categories below. Choose the kind of introduction that feels right for you."/>
  <section className="shell discover-layout">
   <aside className="catalog-aside">
    <p className="micro-label">ALL 5 CATEGORIES</p>
    <nav className="group-selector" aria-label="Connection categories">
     {GROUPS.map(g=><a key={g.id} href={`/discover?group=${g.id}`} aria-current={group===g.id?"page":undefined} className={group===g.id?"active":""} onClick={e=>{e.preventDefault();selectGroup(g.id)}}>
       <span className="group-number">{groupIcons[g.id]}</span>
       <span className="group-label">{g.label}</span>
       <span className="group-count">{INTENTS.filter(i=>i.group===g.id).length} options</span>
     </a>)}
    </nav>
    <p className="catalog-aside-note">All five categories are shown above. Fees are proposed and checkout is not live.</p>
   </aside>
   <div className="catalog-main" id="category-options">
    <div className="catalog-heading">
     <p className="micro-label">EXPLORE / {active.label.toUpperCase()}</p>
     <h2>{active.label}</h2>
     {showOptions?<p>{items.length} ways to connect. Choose an option to read more before joining early access.</p>:
     <div><p>This section is for adults aged 18 and over. This confirmation only opens the catalog; it does not verify anyone for matching.</p>
     <button type="button" className="button button-rose" onClick={confirmAdultBrowsing}>I’m 18 or older</button></div>}
    </div>
    <div className="intent-list">
     {items.map(i=><button key={i.id} className={selected===i.id?"intent-row selected":"intent-row"} onClick={()=>setSelected(selected===i.id?null:i.id)} aria-expanded={selected===i.id}>
      <span className="intent-title"><b>{i.label}</b><small>{i.description}</small></span>
      <span className="intent-price">{price(i.feeNgn)}<small className="intent-detail-label">{selected===i.id?"Hide details":"View details"}</small></span>
     </button>)}
    </div>
    {intent&&<div className="intent-explainer">
     <button aria-label="Close service details" onClick={()=>setSelected(null)}>×</button>
     <p className="micro-label">YOUR SELECTED INTENTION</p>
     <h3>{intent.label}</h3>
     <p>{intent.description} The connection fee is for the introduction, after you both agree.</p>
     <div><strong>{price(intent.feeNgn)}</strong><span>Connection fee at launch</span></div>
     <a className="button button-rose" href="/early-access">Get launch updates</a>
    </div>}
   </div>
  </section>
  <section className="shell section-end-note"><p><strong>Good to know.</strong> You can change preferences and explore different intentions. Each member chooses which introductions and approved contact methods they allow. Payment doesn't purchase anyone's consent.</p></section>
  <EarlyAccessNudge/>
 </>;
}

