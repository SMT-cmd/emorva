import {useState} from "react";
type Control="paused"|"night"|"weekly"|"crown";
type Summary={settings:Record<Control,number>;today:{title:string;prompt:string};stats:{replies:number;mutual:number};cards:{id:string;text:string;state:string;reports:number}[];history:{slot:string;state:string;mid:number;at:number}[]};
export default function CommunityStudio(){
 const [data,set]=useState<Summary>(),[busy,wait]=useState(false),[error,fail]=useState("");
 async function refresh(body?:object){
 if(busy)return;
 wait(true);fail("");
 try{
 const r=await fetch("/api/community-studio",{cache:"no-store",...(body?{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)}:{})});
 if(!r.ok)throw Error();set(await r.json());
 }catch{fail("Refresh to check the latest status.")}finally{wait(false)}
 }
 const labels={paused:"Pause all publishing",night:"Anonymous Nights · 9:30 PM",weekly:"Weekly programme · 8 PM",crown:"Crown updates · 6 PM"};
 return <details className="community-studio" onToggle={e=>{if(e.currentTarget.open)void refresh()}}><summary>Community Studio</summary>
 {error&&<p role="alert">{error}</p>}
 <button disabled={busy} onClick={()=>void refresh()} type="button">Refresh</button>
 {data&&<>
 <h3>{data.today.title}</h3><p>{data.today.prompt}</p>
 <p>Requests at 4 PM · Cutoff 3:30 PM WAT</p><p>Thursday admirer notes · Saturday photo reviews in Telegram · Spotlight from 8:20 PM</p>
 <p>Last 24 hours · {data.stats.replies} replies · {data.stats.mutual} mutual</p>
 {(Object.keys(labels) as Control[]).map(k=><label key={k}><input type="checkbox" checked={!!data.settings[k]} disabled={busy} onChange={ev=>void refresh({action:k,value:ev.target.checked})}/> {labels[k]}</label>)}
 <h3>Review &amp; schedule</h3>
 {!data.cards.length&&<p>No active submissions.</p>}
 {data.cards.map(c=><article key={c.id}><small>{c.state} · {c.reports} reports</small><p>{c.text}</p>
 {(c.state==="review"?(c.text.startsWith("📸")?["decline"]:["approve","decline"]):["hide"]).map(action=><button type="button" key={action} disabled={busy} onClick={()=>void refresh({action,id:c.id})}>{action==="approve"?"Approve for queue":action==="hide"?"Remove":"Decline"}</button>)}</article>)}
 <details><summary>Delivery history</summary>{data.history.map(h=><p key={h.slot}>{h.slot} · {h.state} {h.mid&&<a href={"https://t.me/Emorva/"+h.mid}>View</a>}</p>)}</details>
 </>}</details>
}
