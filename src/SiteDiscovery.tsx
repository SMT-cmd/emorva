import {useEffect,useRef,useState,type FormEvent} from "react";
import {GROUPS,INTENTS,type GroupId} from "../shared/catalog";
import {PageIntro,MemberSignupNudge} from "./SiteShared";
import "./adult-browsing.css";
const groupIcons:Record<GroupId,string>={social:"01",dating:"02",adult:"03",activities:"04",creators:"05"};
export function AdultBrowsingForm({onConfirm}:{onConfirm:()=>void}){
 const [age,setAge]=useState("");
 const [confirmed,setConfirmed]=useState(false);
 const [error,setError]=useState<"age"|"confirmation"|null>(null);
 const ageField=useRef<HTMLInputElement>(null);
 const confirmationField=useRef<HTMLInputElement>(null);

 function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  const years=age.trim();
  if(!/^[0-9]{2}$/.test(years)||Number(years)<18){
   setError("age");
   ageField.current?.focus();
   return;
  }
  if(!confirmed){
   setError("confirmation");
   confirmationField.current?.focus();
   return;
  }
  onConfirm();
 }

 return <form className="adult-browsing" noValidate onSubmit={submit} aria-describedby="adult-browsing-scope">
  <h3>Confirm your age to browse</h3>
  <p id="adult-browsing-scope">For ages 18 and over. This opens the catalogue only. It does not verify your age or enable member search, matching, payments or media sharing.</p>
  <label className="adult-browsing-age">
   <span>Age (in years)</span>
   <input ref={ageField} type="text" inputMode="numeric" pattern="[0-9]{2}" autoComplete="off" required
    value={age} aria-invalid={error==="age"||undefined}
    aria-describedby={error==="age"?"adult-browsing-error":undefined}
    onChange={event=>{setAge(event.target.value);if(error==="age")setError(null);}}/>
  </label>
  <label className="adult-browsing-confirmation">
   <input ref={confirmationField} type="checkbox" required checked={confirmed}
    aria-invalid={error==="confirmation"||undefined}
    aria-describedby={error==="confirmation"?"adult-browsing-error":undefined}
    onChange={event=>{setConfirmed(event.target.checked);if(error==="confirmation")setError(null);}}/>
   <span>I confirm I’m 18 or older.</span>
  </label>
  {error&&<p id="adult-browsing-error" className="adult-browsing-error" role="alert">
   {error==="age"?"Enter an age from 18 to 99 in whole years.":"Check the box to confirm you’re 18 or older."}
  </p>}
  <button type="submit" className="button button-rose">Continue browsing</button>
 </form>;
}

export function Discover(){
 const [adultBrowsing,setAdultBrowsing]=useState(()=>{
   try{return window.sessionStorage.getItem("emorva-adult-browsing")==="yes";}catch{return false;}
 });
 const catalogueHeading=useRef<HTMLHeadingElement>(null);
 const focusCatalogue=useRef(false);
 useEffect(()=>{
   if(adultBrowsing&&focusCatalogue.current){
     focusCatalogue.current=false;
     catalogueHeading.current?.focus();
   }
 },[adultBrowsing]);
 function confirmAdultBrowsing(){
   try{window.sessionStorage.setItem("emorva-adult-browsing","yes");}catch{}
   focusCatalogue.current=true;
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
       <span className="group-count">{INTENTS.filter(i=>i.group===g.id).length} {INTENTS.filter(i=>i.group===g.id).length===1?"option":"options"}</span>
     </a>)}
    </nav>
    <p className="catalog-aside-note">Browse the categories here. To look for people, open your Emorva account.</p>
   </aside>
   <div className="catalog-main" id="category-options">
    <div className="catalog-heading">
     <p className="micro-label">EXPLORE / {active.label.toUpperCase()}</p>
     <h2 ref={catalogueHeading} tabIndex={-1}>{active.label}</h2>
     {showOptions?<p>{items.length} {items.length===1?"way":"ways"} to connect. Choose an option to see how it works.</p>:
     <AdultBrowsingForm onConfirm={confirmAdultBrowsing}/>}
    </div>
    <div className="intent-list">
     {items.map(i=><button key={i.id} className={selected===i.id?"intent-row selected":"intent-row"} onClick={()=>setSelected(selected===i.id?null:i.id)} aria-expanded={selected===i.id}>
      <span className="intent-title"><b>{i.label}</b><small>{i.description}</small></span>
      <span className="intent-price"><small className="intent-detail-label">{selected===i.id?"Hide details":"View details"}</small></span>
     </button>)}
    </div>
    {intent&&<div className="intent-explainer">
     <button aria-label="Close service details" onClick={()=>setSelected(null)}>×</button>
     <p className="micro-label">YOUR SELECTED INTENTION</p>
     <h3>{intent.label}</h3>
     <p>{intent.description} The connection fee is for the introduction, after you both agree.</p>
     <div><span>When checkout is available, you’ll see your exact fee before confirming.</span></div>
     <a className="button button-rose" href="/sign-in/email">Sign up or sign in</a>
    </div>}
   </div>
  </section>
  <section className="shell section-end-note"><p><strong>Good to know.</strong> You can change preferences and explore different intentions. Each member chooses which introductions and approved contact methods they allow. Payment doesn't purchase anyone's consent.</p></section>
  <MemberSignupNudge/>
 </>;
}

