import {CrownPortrait} from "./CrownPortrait";
import type {PortraitFocus} from "../shared/crown-portrait";
export type PublicContestant = {slug:string;display_name:string;photo_key:string;votes:number;focus?:PortraitFocus};
export function CrownGallery({entries,round,search,onSearch,photo,canVote,open,supporterOnly=false,agentInvite=null}:{entries:PublicContestant[];round:string;search:string;onSearch:(s:string)=>void;photo:(key:string)=>string;canVote:boolean;open:boolean;supporterOnly?:boolean;agentInvite?:string|null}){
 const shown=entries.filter(e=>e.display_name.toLowerCase().includes(search.trim().toLowerCase()));
 return <section className="cr-gallery" id="leaderboard" aria-labelledby="cr-contestants-title">
  <div className="cr-gallery-header"><h2 id="cr-contestants-title">Contestants</h2>{entries.length>0&&<span>{entries.length.toLocaleString('en-NG')} participating</span>}</div>
  {entries.length>0&&<input type="search" aria-label="Find a contestant" placeholder="Find a contestant" value={search} onChange={e=>onSearch(e.target.value)}/>}
  {!entries.length&&open&&<div className="cr-empty"><p>{supporterOnly?"Approved contestants will appear here.":"No portraits published yet. Approved contestants will appear here; vote when the announced voting window opens."}</p></div>}
  {!entries.length&&!open&&<div className="cr-empty"><p>Check back for the next line-up.</p></div>}
  {entries.length>0&&!shown.length&&<div className="cr-empty"><p>No matches.</p><button className="cr-text" onClick={()=>onSearch('')}>Clear search</button></div>}
  <div className="cr-contestant-grid">{shown.map(e=><a className="cr-contestant" key={e.slug} href={canVote||agentInvite?'/crown?round='+encodeURIComponent(round)+'&entry='+encodeURIComponent(e.slug)+'&votes=2'+(agentInvite?'&agentInvite='+encodeURIComponent(agentInvite):'')+'#votes':'/vote/'+encodeURIComponent(round)+'/'+encodeURIComponent(e.slug)}><CrownPortrait src={photo(e.photo_key)} alt={'Contest portrait of '+e.display_name} focus={e.focus} lazy/><div className="cr-card-copy"><strong>{e.display_name}</strong><small>{e.votes.toLocaleString('en-NG')} {e.votes===1?'vote':'votes'}</small><span>{canVote?'Vote':'View contestant'}</span></div></a>)}</div>
 </section>;
}
