/** UI-only confirmation. The ledger, permission and idempotency checks remain server-side. */
export type CreditAction={action:string;requestId?:string;units?:number;agentId?:string;[key:string]:unknown};
export type CreditReply={request?:{id:string;units:number;state:string;receiptId?:string|null}|null;selected?:{id:string}|null;application?:{name:string;state:string}|null;currentAgent?:{whatsapp?:string|null;telegram?:string|null}|null};
const whatsapp=(v:unknown)=>typeof v==="string"&&v!==""?v.trim().replace(/[ ()-]/g,""):null;
const telegram=(v:unknown)=>typeof v==="string"&&v!==""?v.trim().replace(/^@/,"").toLowerCase():null;
export function confirmedCreditAction(action:CreditAction,result:CreditReply|null|undefined):boolean{
 if(!result)return false;
 const request=result.request;
 const matchingRequest=typeof action.requestId==="string"&&!!action.requestId&&request?.id===action.requestId;
 switch(action.action){
  case "request":return matchingRequest&&request?.state==="requested"&&Number.isSafeInteger(action.units)&&request.units===action.units;
  case "fulfil":return matchingRequest&&request?.state==="fulfilled"&&typeof request.receiptId==="string"&&!!request.receiptId;
  case "cancel":return matchingRequest&&request?.state==="cancelled";
  case "select":return typeof action.agentId==="string"&&!!action.agentId&&result.selected?.id===action.agentId;
  case "apply":return typeof action.name==="string"&&result.application?.name===action.name.trim()&&["pending","approved"].includes(result.application.state);
  case "set_agent_contacts":return !!result.currentAgent&&result.currentAgent.whatsapp===whatsapp(action.whatsapp)&&result.currentAgent.telegram===telegram(action.telegram);
  default:return false;
 }
}
