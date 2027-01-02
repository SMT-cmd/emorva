import {ApiError,bodyJson,responseError} from "../_lib/auth.js";
import {sameOrigin} from "../_lib/telegram-web-session.js";
import {getWebsiteMember} from "../_lib/website-member.js";
import {guestBuyer} from "../_lib/crown-guest-buyer.js";
import {refreshDirectCrownOrder} from "../_lib/crown-paystack.js";
const headers={"cache-control":"private, no-store","vary":"Cookie","referrer-policy":"no-referrer","x-content-type-options":"nosniff"};
export async function onRequestPost({request,env}){
 try{
  sameOrigin(request);const origin=new URL(request.url).origin;
  if(origin!=="https://emorva.afrinethub.com.ng")throw new ApiError(404,"Payment receipt unavailable.");
  const body=await bodyJson(request,300);
  const member=await getWebsiteMember(request,env),guest=await guestBuyer(request);
  const result=await refreshDirectCrownOrder({env,origin,reference:body.reference,memberId:member?.id,guestId:guest?.id});
  return Response.json(result,{headers});
 }catch(e){const response=responseError(e);for(const [k,v] of Object.entries(headers))response.headers.set(k,v);return response;}
}
export function onRequestGet(){return new Response(null,{status:405,headers:{...headers,allow:"POST"}})}
