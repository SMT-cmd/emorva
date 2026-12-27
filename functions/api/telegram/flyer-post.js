import {flyerPost} from "../../_lib/telegram-flyer-operator.js";
export const onRequestPost=({request,env})=>flyerPost(request,env,{publicKey:"fa124f07c377005db51fee4b3a67d35462df0e95104a801e415958569deaa62d",expiresAt:1798408800});
export const onRequestGet=()=>new Response(null,{status:404,headers:{"cache-control":"no-store"}});
