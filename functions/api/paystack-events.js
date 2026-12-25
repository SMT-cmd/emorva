import {verifiedPaystackEvent,paystackEventIdentity,paystackCredentials} from "../_lib/paystack-direct.js";
import {createPaystackIntroduction,directIntroInstalled} from "../_lib/paystack-introduction.js";
import {receiveCrownPaystackEvent} from "../_lib/crown-paystack.js";
import {ApiError} from "../_lib/auth.js";
const headers={"cache-control":"private, no-store","x-content-type-options":"nosniff","referrer-policy":"no-referrer"};
export async function onRequestPost({request,env}){
 try {
  const url=new URL(request.url);
  if(url.origin!=="https://emorva.afrinethub.com.ng"||url.pathname!=="/api/paystack-events"||url.search||!paystackCredentials(env))
   return new Response(null,{status:404,headers});
  const event=await verifiedPaystackEvent(env,request);
  const identity=paystackEventIdentity(event);
  if(identity){
   if(event.event==="charge.success"){
    if(identity.reference?.startsWith("emorva-direct-intro-")&&directIntroInstalled(env))await createPaystackIntroduction(env).receive(event);
    else if(identity.reference?.startsWith("crown-direct-"))await receiveCrownPaystackEvent({env,event});
   }else{
    // Refund/dispute events may identify only the provider transaction ID.
    // Each installed ledger resolves only its own exact order, never a browser ref.
    if(directIntroInstalled(env))await createPaystackIntroduction(env).receive(event);
    await receiveCrownPaystackEvent({env,event});
   }
  }
  return new Response("Accepted",{status:200,headers});
 }catch(e){return new Response(null,{status:e instanceof ApiError?e.status:503,headers});}
}
export function onRequestGet(){return new Response(null,{status:405,headers:{...headers,allow:"POST"}});}
