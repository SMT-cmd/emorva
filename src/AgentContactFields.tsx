export type AgentContactValues={whatsapp:string;telegram:string};

export default function AgentContactFields({value,onChange,disabled=false}:{
 value:AgentContactValues;onChange:(value:AgentContactValues)=>void;disabled?:boolean;
}){
 return <>
  <label>WhatsApp number (optional)<input type="tel" autoComplete="tel" maxLength={40} placeholder="+234 801 234 5678" value={value.whatsapp}
   readOnly={disabled} onChange={event=>onChange({...value,whatsapp:event.target.value})}/></label>
  <label>Telegram username (optional)<input type="text" autoComplete="off" autoCapitalize="off" spellCheck={false} maxLength={40} placeholder="@yourusername" value={value.telegram}
   readOnly={disabled} onChange={event=>onChange({...value,telegram:event.target.value})}/></label>
 </>;
}
