// A pending browser state is not evidence of adulthood. Reconcile the signed-in
// member's saved provider attempt before reopening it. A new provider session
// may only be initiated by the explicit start action, not by a page load.
export type AgeJourneyAction="load"|"begin"|"check";
type AgeResponse={state?:string;url?:string};
export async function requestAgeJourney<T extends AgeResponse>(
 action:AgeJourneyAction,priorState:string,request:(operation?:"begin"|"check")=>Promise<T>
):Promise<T>{
 if(action==="begin"&&priorState==="pending"){
  const checked=await request("check");
  if(checked.state==="pending"||checked.state==="expired")return request("begin");
  return checked;
 }
 return request(action==="load"?undefined:action);
}
export function mayRefreshPendingAgeResult(visible:boolean,state:string,inFlight:boolean,returning:boolean,elapsedMs:number){
 return visible&&state==="pending"&&!inFlight&&(returning||elapsedMs>=5000);
}
