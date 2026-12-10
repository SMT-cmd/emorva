import {authenticate,bodyJson,ApiError,responseError} from "../_lib/auth.js";
import {changeFreeAvailability} from "../_lib/free-availability.js";
async function handle(request,env,action){
 if(env.FREE_AVAILABILITY_ENABLED!=="true")throw new ApiError(404,"Availability isn’t open yet.");
 const {telegramId}=await authenticate(request,env);
 const result=await changeFreeAvailability(env.DB,telegramId,action);
 if(result.eligible===false)throw new ApiError(403,"Verify your age and turn on profile visibility before setting availability.");
 return Response.json(result,{headers:{"cache-control":"no-store"}});
}
export async function onRequestGet({request,env}){
 try{return await handle(request,env,"status")}catch(e){return responseError(e)}
}
export async function onRequestPost({request,env}){
 try{
  const {action}=await bodyJson(request);
  if(action!=="start"&&action!=="pause")throw new ApiError(400,"Choose start or pause.");
  return await handle(request,env,action);
 }catch(e){return responseError(e)}
}
