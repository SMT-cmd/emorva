import {useState,type FormEvent} from "react";
import "./agency-demo.css";

type Agent={id:string;name:string;state:"pending"|"approved";stock:number};
type Model={agents:Agent[];issued:number;fulfilled:number;requests:{code:string;agent:string;units:number;done:boolean}[]};
type View="founder"|"apply"|"agent"|"member";
const storage="emorva-agency-demo-v1";
const nf=new Intl.NumberFormat("en-NG");
const testPath="/workspace-demo";
const viewUrl=(name:View,id?:string)=>testPath+"?view="+name+(id?"&agent="+encodeURIComponent(id):"");
const seed:Model={
 agents:[{id:"founder",name:"Emorva founder",state:"approved",stock:10000},{id:"demo-abe",name:"Abe’s Community",state:"approved",stock:30000},{id:"demo-chi",name:"Chi’s Group",state:"pending",stock:0}],
 issued:40000,fulfilled:0,requests:[]
};
function initial():Model{
 try{const raw=localStorage.getItem(storage); return raw?JSON.parse(raw) as Model:seed;}catch{return seed;}
}
function readView(raw:string|null):View{return raw==="apply"||raw==="agent"||raw==="member"?raw:"founder";}
export default function AgencyDemo(){
 const query=new URLSearchParams(location.search);
 const view=readView(query.get("view"));
 const [m,setModel]=useState<Model>(initial);
 const [name,setName]=useState("");
 const [units,setUnits]=useState("5000");
 const [selected,setSelected]=useState(query.get("agent")||"");
 const [notice,setNotice]=useState("");
 const [generated,setGenerated]=useState("");
 const approved=m.agents.filter(a=>a.state==="approved");
 const chosen=approved.find(a=>a.id===selected);
 const agent=chosen||approved.find(a=>a.id==="demo-abe")||approved[0];
 const memberLink=query.has("agent")&&!!chosen;
 const update=(next:Model)=>{localStorage.setItem(storage,JSON.stringify(next));setModel(next);};
 const qty=()=>{const v=Number(units);return Number.isSafeInteger(v)&&v>0&&v<=1000000?v:0;};
 const change=(id:string,f:(a:Agent)=>Agent)=>m.agents.map(a=>a.id===id?f(a):a);
 const reqCode=()=>("DEMO-"+crypto.randomUUID().slice(0,8).toUpperCase());
 const copy=async(path:string)=>{const url=new URL(path,location.origin).href;setGenerated(url);try{await navigator.clipboard.writeText(url);setNotice("Demo link copied.");}catch{setNotice("Demo link ready to copy below.");}};
 function apply(e:FormEvent){e.preventDefault();const n=name.trim();if(n.length<2||n.length>50)return;const id="demo-"+crypto.randomUUID().slice(0,8);
  update({...m,agents:[...m.agents,{id,name:n,state:"pending",stock:0}]});setName("");setNotice("Demo application submitted. The founder must approve it before a referral link is available.");}
 function issue(e:FormEvent){e.preventDefault();const n=qty();if(!chosen||!n){setNotice("Choose an approved agent and enter 1–1,000,000 test credits.");return;}
  update({...m,issued:m.issued+n,agents:change(chosen.id,a=>({...a,stock:a.stock+n}))});setNotice(nf.format(n)+" test credits added to "+chosen.name+". No money moved.");}
 function request(e:FormEvent){e.preventDefault();const n=qty();if(!chosen||!n){setNotice("Choose an agent and enter the number of credits you need.");return;}
  const code=reqCode();update({...m,requests:[...m.requests,{code,agent:chosen.id,units:n,done:false}]});setNotice(code+" sent to the demo inbox for "+chosen.name+". No real message or payment was sent.");}
 function fulfil(code:string){const item=m.requests.find(r=>r.code===code&&r.agent===agent?.id&&!r.done);if(!item||!agent)return;if(agent.stock<item.units){setNotice("Not enough agent stock. Ask the founder to issue more test credits.");return;}
  update({...m,agents:change(agent.id,a=>({...a,stock:a.stock-item.units})),fulfilled:m.fulfilled+item.units,requests:m.requests.map(r=>r.code===code?{...r,done:true}:r)});setNotice(code+" fulfilled once. Only test credits were used.");}
 const heading={founder:"Founder workspace",apply:"Apply to become an agent",agent:"Agent workspace",member:"Request credits"}[view];
 return <main className="agency-demo">
 <header className="agency-nav"><a href={testPath} className="agency-mark">emorva<span>.</span></a><span className="agency-demo-pill">TEST DATA ONLY</span></header>
 <section className="agency-hero"><p>EMORVA · AGENCY WORKSPACE</p><h1>{heading}</h1><div>Website-only preview. No real accounts, payments, wallet changes or messages.</div></section>
 <nav className="agency-tabs" aria-label="Demo roles">{([["founder","Founder"],["apply","Agent application"],["agent","Agent"],["member","Member"]] as [View,string][]).map(([id,t])=><a key={id} className={view===id?"on":""} href={viewUrl(id)}>{t}</a>)}</nav>
 {view==="founder"&&<>
  <div className="agency-metrics"><div><span>Approved agents</span><strong>{approved.length}</strong></div><div><span>Test credits issued</span><strong>{nf.format(m.issued)}</strong></div><div><span>Test credits fulfilled</span><strong>{nf.format(m.fulfilled)}</strong></div></div>
  <section className="agency-card"><h2>Invite agents</h2><p>Applications stay pending until you approve them. Your founder account also has its own agent profile.</p><button onClick={()=>void copy(viewUrl("apply"))}>Copy demo application link</button></section>
  <section className="agency-card"><h2>Issue test stock</h2><form onSubmit={issue} className="agency-form"><label>Agent<select value={selected} onChange={e=>setSelected(e.target.value)}><option value="">Choose an agent</option>{approved.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label><label>Credits<input inputMode="numeric" value={units} onChange={e=>setUnits(e.target.value)}/></label><button>Issue test credits</button></form></section>
  <section className="agency-card"><h2>Agents and applications</h2>{m.agents.map(a=><div className="agency-row" key={a.id}><div><strong>{a.name}</strong><span>{a.state==="approved"?nf.format(a.stock)+" credits available":"Approval pending"}</span></div>{a.state==="pending"?<button onClick={()=>{update({...m,agents:change(a.id,x=>({...x,state:"approved"}))});setNotice(a.name+" approved in the demo.");}}>Approve demo agent</button>:<a href={viewUrl("agent",a.id)}>View workspace</a>}</div>)}</section>
 </>}
 {view==="apply"&&<section className="agency-card"><h2>Agent application</h2><p>Use a made-up group name. No personal information is needed in this preview.</p><form onSubmit={apply} className="agency-form"><label>Demo group name<input value={name} maxLength={50} required onChange={e=>setName(e.target.value)} placeholder="Example: Lagos Social Club"/></label><button>Submit demo application</button></form></section>}
 {view==="agent"&&agent&&<>
  <section className="agency-card"><label className="agency-label">View demo agent<select value={agent.id} onChange={e=>setSelected(e.target.value)}>{approved.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label><h2>{agent.name}</h2><p>{nf.format(agent.stock)} test credits available. Only the founder issues stock; agents fulfil their own requests.</p><button onClick={()=>void copy(viewUrl("member",agent.id))}>Copy my demo referral link</button></section>
  <section className="agency-card"><h2>Requests for this agent</h2>{m.requests.filter(r=>r.agent===agent.id).length===0&&<p>No requests yet. Open this agent’s demo referral link to make one.</p>}{m.requests.filter(r=>r.agent===agent.id).map(r=><div className="agency-row" key={r.code}><div><strong>{r.code}</strong><span>{nf.format(r.units)} test credits</span></div>{r.done?<span>Fulfilled</span>:<button onClick={()=>fulfil(r.code)}>Fulfil test request</button>}</div>)}</section>
 </>}
 {view==="member"&&<section className="agency-card"><h2>{memberLink?"Your referral agent":"Choose an approved demo agent"}</h2><p>{memberLink?"This preview remembers the agent on the referral link.":"Members who arrive without a referral can choose an approved agent, including the founder."}</p><form onSubmit={request} className="agency-form"><label>Agent<select value={selected} disabled={memberLink} onChange={e=>setSelected(e.target.value)}><option value="">Choose an agent</option>{approved.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label><label>Credits<input inputMode="numeric" value={units} onChange={e=>setUnits(e.target.value)}/></label><button>Create test request</button></form></section>}
 <p className="agency-notice" role="status" aria-live="polite">{notice}</p>{generated&&<div className="agency-generated"><label>Demo link<input readOnly value={generated} onFocus={e=>e.target.select()}/></label></div>}
 <footer>Preview data is stored only in this browser. It is not shared with other visitors. <button className="agency-reset" onClick={()=>{update(seed);setNotice("Demo reset.");}}>Reset this demo</button></footer>
 </main>;
}
