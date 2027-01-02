import {useEffect,useState} from "react"
type Preview={name?:string;selfie?:string;document?:string}
type List={rows:Task[];counts?:{total:number;men:number;women:number};profiles?:{name:string;gender:string;age:number;city:string;region:string;status:string}[]}
async function post<T=Preview>(body:object,path="reviews"){
 const r=await fetch("/api/"+path,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)})
 const v=await r.json() as T & {error?:string}
 if(!r.ok)throw Error(v.error||"Refresh your reviews and try again.")
 return v
}
export function Reviewer({select}:{select?:(id:string)=>void}){
 const [option,set]=useState<{name:string;agent:string}>()
 useEffect(()=>{let live=true;post<{name:string;agent:string}>({action:"option"}).then(v=>{if(live)set(v)}).catch(()=>{});return()=>{live=false}},[])
 if(!option?.agent)return null
 return <label className={select?"cr-check":"account-age-confirmation"}><input type="checkbox" name="reviewAgent" value={option.agent} onChange={e=>select?.(e.target.checked?option.agent:"")}/><span>{select?<>Allow {option.name} to review my Crown name and portrait and make a recommendation to Emorva’s review team.</>:<>Allow {option.name}, my assigned agent, to privately view my headshot and age evidence and decide my age check. The Founder can also review without waiting. Cover your ID number, address and other unrelated details before submitting.</>} Optional. Otherwise the Founder handles review.</span></label>
}
type Task={id:string;ref:string;round:string;kind:string;name?:string;ready:number;outcome:string;byAgent:number;reviewer:string;seen:number;flagged:number;recommendation?:string;recommendationSeen?:number;agentName?:string;agentEvidence?:number;notification?:{state:string;channel?:string}|null}
export function ReviewInbox({owner=false}:{owner?:boolean}){
 const [profiles,people]=useState<{name:string;gender:string;age:number;city:string;region:string;status:string}[]>([])
 const [rows,set]=useState<Task[]>([]),[busy,lock]=useState(false),[error,warn]=useState(""),[counts,count]=useState<{total:number;men:number;women:number}>()
 const [view,show]=useState<{id:string;name?:string;selfie:string;document?:string}>()
 const [loaded,setLoaded]=useState({selfie:false,document:false})
 async function load(){const v=await post<List>({action:"list",owner});set(v.rows);count(v.counts);people(v.profiles||[])}
 async function act(t?:Task,action=""){
  lock(true);warn("");show(undefined);setLoaded({selfie:false,document:false})
  try{
   if(t){
    const ageAction=!owner&&t.round==="match"&&t.agentEvidence&&["view","verify","retry"].includes(action);
    const data=ageAction?await post({agent:true,action,id:t.ref.slice(6)},"age-assurance"):await post({owner,action,id:t.id})
    if(data.selfie){show({...data,id:t.id,selfie:data.selfie});return}
   }
   await load()
  }catch(e){warn(e instanceof Error?e.message:"Try again.")}finally{lock(false)}
 }
 useEffect(()=>{void act()},[owner])
 useEffect(()=>{if(view){const timer=setTimeout(()=>show(undefined),120000);return()=>clearTimeout(timer)}},[view])
 const list=rows.filter(t=>!t.outcome||Boolean(t.byAgent)===owner||owner&&!!t.recommendation)
 return <section className="task-fields">
 <h3>{owner?"Agent decisions and matchmaking":"Member reviews"}</h3>
 {counts&&<p>{counts.total} attributed members · Shared profiles: {counts.women} women · {counts.men} men</p>}
 {profiles.map((p,i)=><p key={i}><strong>{p.name||"Member"}</strong> · {[p.gender,p.age,p.city,p.region,p.status==="passed"?"Age verified":"Awaiting verification"].filter(Boolean).join(" · ")}</p>)}
 {!owner&&<p>Review consenting members. You or the Founder can complete an opted-in age check; legacy private checks remain with the Founder.</p>}
 {error&&<p role="alert">{error}</p>}
 {!busy&&!error&&!list.length&&<p>{owner?"No agent recommendations waiting. Private age submissions appear in Age reviews above.":"No reviews waiting."}</p>}
 {list.map(t=>{
 const match=t.round==="match",open=view?.id===t.id
 const button=(action:string,label:string)=><button type="button" className="founder-light-action" disabled={busy} onClick={()=>void act(t,action)}>{label}</button>
 return <article key={t.id} style={{paddingBlock:12,borderBottom:"1px solid #af947854"}}>
 <strong>{match?"Matchmaking":t.kind==="age"?"Age check":"Crown portrait"} · {t.name||t.ref.slice(-6)}</strong>
 {t.outcome?<><p>{t.reviewer} · {t.outcome}{t.flagged?" · Flagged; fresh review required":""}{t.seen?" · Seen":""}</p>
 <p>Seen acknowledges the final decision without changing it.</p>
 <div className="application-actions">{!t.seen&&Boolean(t.byAgent)===owner&&button("seen","Seen")}{owner&&!t.flagged&&t.byAgent===1&&(match||t.outcome==="approve")&&button("flag","Flag, hide and reopen")}</div></>
 :t.flagged&&!owner?<p>Flagged for Founder review.</p>
 :owner?<>{!match&&t.flagged&&t.notification&&<p role="status">{t.notification.state==="accepted"?"Replacement notification accepted by "+(t.notification.channel==="telegram"?"Telegram":"email provider")+".":t.notification.state==="check"?"Replacement notification unconfirmed.":t.notification.state==="unavailable"?"No authorized channel could deliver the replacement notice.":t.notification.state==="cancelled"?"Replacement notice cancelled.":"Replacement notification queued."}</p>}<p>{t.flagged?"Flagged · ":""}{t.recommendation?((t.agentName||"Agent")+" recommends "+(t.recommendation==="approve"?"approval":"decline")+(t.recommendationSeen?" · Seen":"")):(match?"Age check ready for Founder review":"Agent recommendation optional")}</p>
 <div className="application-actions">{t.recommendation&&!t.recommendationSeen&&button("seen","Seen")}{!t.flagged&&button("flag","Flag for review")}</div>
 {match?<><p>{t.ready?"Age verified privately":"Founder can review privately right now."}</p>{!t.ready&&<a href={"/founder#founder-reviews="+encodeURIComponent(t.ref.slice(6))}>Open private age check</a>}<div className="application-actions">{t.ready&&button("approve","Approve matchmaking")}{button("decline","Decline matchmaking")}</div></>:<a href={"/crown?manage=1#review-"+encodeURIComponent(t.ref)}>Open Crown Review</a>}</>
 :match&&t.agentEvidence?<><p>Private age check. Confirm that both photos are clear, the face corresponds to the ID, and the saved age is accurate. If uncertain, request new photos.</p>{open&&view?.document?<><img style={{display:"block",maxWidth:"100%",maxHeight:"50vh",objectFit:"contain"}} src={view.selfie} alt="Private headshot" onLoad={()=>setLoaded(v=>({...v,selfie:true}))} onError={()=>setLoaded(v=>({...v,selfie:false}))}/><img style={{display:"block",maxWidth:"100%",maxHeight:"50vh",objectFit:"contain"}} src={view.document} alt="Private age evidence" onLoad={()=>setLoaded(v=>({...v,document:true}))} onError={()=>setLoaded(v=>({...v,document:false}))}/><div className="application-actions"><button type="button" className="founder-light-action" disabled={busy||!loaded.selfie||!loaded.document} onClick={()=>void act(t,"verify")}>Verify age</button>{button("retry","Request new photos")}<button type="button" onClick={()=>show(undefined)}>Close</button></div></>:button("view","Review private photos")}</>:t.recommendation?<p>Recommendation: {t.recommendation==="approve"?"Approve":"Decline"}. Awaiting the Founder’s final decision.</p>
 :match?<><p>{t.ready?"Age verified privately":"Private age verification pending. You can recommend from the consented profile only."}</p><div className="application-actions">{button("recommend-approve","Recommend approval")}{button("recommend-decline","Recommend decline")}</div></>
 :open&&view?<><p>{view.name}</p>
 <img style={{display:"block",width:"100%",maxHeight:"55vh",objectFit:"contain",marginBlock:12}} src={view.selfie} alt="Contestant"/>
 <div className="application-actions">{button("recommend-approve","Recommend approval")}{button("recommend-decline","Recommend decline")}<button type="button" onClick={()=>show(undefined)}>Close</button></div></>
 :<div className="application-actions">{button("portrait","Review portrait")}</div>}

 </article>})}
 <button type="button" className="founder-light-action" disabled={busy} onClick={()=>void act()}>{busy?"Loading…":"Refresh reviews"}</button>
 </section>
}
type Sharing={agent?:string;name?:string;share:boolean;contacts:boolean}
export function DirectorySharing(){
 const [s,set]=useState<Sharing>(),[note,tell]=useState("")
 useEffect(()=>{post<Sharing>({action:"sharing"}).then(set).catch(()=>{})},[])
 if(!s)return null
 async function update(share:boolean,contacts:boolean){
  tell("Saving…")
  try{set(await post<Sharing>({action:"sharing",save:true,agent:share?s?.agent:null,contacts}));tell("Saved")}catch{tell("Please try again.")}
 }
 return <section className="task-fields"><h3>Member privacy</h3>
 {s.agent&&<label><input type="checkbox" disabled={note==="Saving…"} checked={s.share} onChange={e=>void update(e.target.checked,s.contacts)}/> Show my profile name, age, gender, city, state and age status to {s.name}.</label>}
 <label><input type="checkbox" disabled={note==="Saving…"} checked={s.contacts} onChange={e=>void update(s.share,e.target.checked)}/> Share my saved phone number and linked Telegram ID with Emorva’s administrator for personal assistance.</label>
 <small role="status">{note}</small></section>
}
