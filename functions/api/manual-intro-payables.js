import {ApiError,bodyJson,responseError} from "../_lib/auth.js";
import {founderAccess} from "../_lib/founder-access.js";
import {sameOrigin} from "../_lib/telegram-web-session.js";
import {manualIntroInstalled} from "../_lib/paystack-introduction.js";
import {manualIntroPayables} from "../_lib/manual-intro-payables.js";
const headers={"cache-control":"private, no-store","vary":"Cookie","referrer-policy":"no-referrer"};
async function handle({request,env}){
 try{
  if(!manualIntroInstalled(env))throw new ApiError(404,"Manual payout review is unavailable.");
  const f=await founderAccess(request,env);if(!f?.memberId)throw new ApiError(403,"Founder access required.");
  const service=manualIntroPayables(env);
  if(request.method==="GET"||request.method==="HEAD")return Response.json(await service.list(f.memberId),{headers});
  sameOrigin(request);
  return Response.json(await service.record(f.memberId,await bodyJson(request,1200)),{headers});
 }catch(e){const response=responseError(e);for(const [k,v] of Object.entries(headers))response.headers.set(k,v);return response;}
}
export const onRequestGet=handle;
export const onRequestPost=handle;
