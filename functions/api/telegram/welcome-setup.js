import {welcomeSetup} from "../../_lib/telegram-welcome-operator.js";
// Temporary public verification key, deliberately short expiry; private key is never deployed.
export const onRequestPost=({request,env})=>welcomeSetup(request,env,{publicKey:"3b78a9b251d3960277a8837d4b0f89d9e4d867176985b3d8c98b66f2e1763400",expiresAt:1798390302});
export const onRequestGet=()=>new Response(null,{status:404,headers:{"cache-control":"no-store"}});
