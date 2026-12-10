import {authenticate,bodyJson,responseError} from "../_lib/auth.js";
import {sameOrigin} from "../_lib/telegram-web-session.js";
import {founderPairingEnabled,redeemFounderPairing} from "../_lib/telegram-founder-pairing.js";

const reply=body=>Response.json(body,{headers:{"cache-control":"no-store","referrer-policy":"no-referrer"}});
export function onRequestGet({env}){
 return reply({enabled:founderPairingEnabled(env)});
}
export async function onRequestPost({request,env}){
 try{
  if(!founderPairingEnabled(env))return Response.json({error:"Founder pairing is not open."},{status:404,headers:{"cache-control":"no-store","referrer-policy":"no-referrer"}});
  sameOrigin(request);
  const actor=await authenticate(request,env,300);
  const {code}=await bodyJson(request,512);
  await redeemFounderPairing(env,actor.telegramId,code);
  return reply({paired:true});
 }catch(error){return responseError(error);}
}
