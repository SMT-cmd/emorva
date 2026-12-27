import {welcomeSetup} from "../../_lib/telegram-welcome-operator.js";
// Temporary public verification key, deliberately short expiry; private key is never deployed.
export const onRequestPost=({request,env})=>welcomeSetup(request,env,{publicKey:"dfde34fa6af1b76d0b8573a93461bc62e250db7815e1893149cfe713908793d8",expiresAt:1798391986});
export const onRequestGet=()=>new Response(null,{status:404,headers:{"cache-control":"no-store"}});
