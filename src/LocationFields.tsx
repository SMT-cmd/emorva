import {useId,useState} from "react";
import {lgaSuggestions,ngStates} from "../shared/nigeria-locations";

export function LocationFields({state,lga,onState,onLga,search=false}:{
 state:string;lga:string;onState:(value:string)=>void;onLga:(value:string)=>void;search?:boolean;
}){
 const [query,setQuery]=useState("");
 const helpId=useId();
 const choices=lgaSuggestions(state,query);
 const options=lga&&!choices.includes(lga)?[lga,...choices]:choices;
 return <div className="member-location">
  <div className="member-two">
   <label>State<select value={state} onChange={e=>{setQuery("");onState(e.target.value);}}>
    <option value="">{search?"All states":"Choose a state (optional)"}</option>
    {ngStates.map(name=><option key={name} value={name}>{name==="Federal Capital Territory"?"FCT (Abuja)":name}</option>)}
   </select></label>
   <label>Local government area<select aria-describedby={helpId} disabled={!state} value={lga} onChange={e=>onLga(e.target.value)}>
    <option value="">{search?"All LGAs in the state":"Choose an LGA (optional)"}</option>
    {options.map(name=><option key={name} value={name}>{name}</option>)}
   </select></label>
  </div>
  {state&&<details className="member-location-options"><summary>Find an LGA by name</summary><label className="member-location-filter"><span className="location-filter-label">LGA name</span><input value={query} maxLength={60} placeholder={state==="Ogun"?"e.g. Owode":"Type part of the name"} onChange={e=>setQuery(e.target.value)}/></label></details>}
  <p id={helpId} className="member-note" aria-live="polite">{!state?(search?"Leave location blank to search nationwide.":"Choose a state to see its local government areas."):query&&!choices.length?"No LGA has that name. Try a shorter name, or enter your town or area below.":"Select an LGA if you want to narrow the location."}</p>
 </div>;
}
