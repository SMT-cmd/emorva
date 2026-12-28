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

// Provider return URLs are not proof. Keep the contest context in a safe,
// ordinary local application route that survives refresh and email re-login.
export function ageJourneyReturnPath(fromCrown:boolean){
 return "/app?view=profile"+(fromCrown?"&from=crown":"")+"#age-verification";
}
export function isCrownAgeJourney(search:string,saved:boolean){
 const q=new URLSearchParams(search);
 return q.get("from")==="crown"||(q.get("age-check")==="return"&&saved);
}
// Only recheck a pending result in the visible signed-in page. A provider may
// finish reviewing after returning the browser; stop after four spaced checks.
export function mayPollAgeResult(visible:boolean,state:string,inFlight:boolean,remaining:number,elapsedMs:number){
 return visible&&state==="pending"&&!inFlight&&remaining>0&&elapsedMs>=15000;
}
