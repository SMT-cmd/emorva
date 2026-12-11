/** Local presentation state only. Navigation cannot execute a server mutation. */
export type TaskStep={current:number;total:number};
export function taskStep(current:number,total:number):TaskStep{
 const size=Math.max(1,Math.floor(total)||1);
 return {current:Math.min(size,Math.max(1,Math.floor(current)||1)),total:size};
}
export function emailJourney(mode:"login"|"signup"|"confirm"|"recover"|"reset",part:0|1):TaskStep{
 if(mode==="login")return taskStep(part+1,2);
 if(mode==="signup")return taskStep(part+1,3);
 if(mode==="confirm")return taskStep(3,3);
 if(mode==="recover")return taskStep(1,3);
 return taskStep(part+2,3);
}
/** A pending allocation must retry the original idempotent request, never restart. */
export function allocationStage(hasAgent:boolean,review:boolean,hasPending:boolean):"agent"|"amount"|"review"{
 return hasPending?"review":!hasAgent?"agent":review?"review":"amount";
}
