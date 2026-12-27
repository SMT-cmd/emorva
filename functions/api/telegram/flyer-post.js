import {flyerPost} from "../../_lib/telegram-flyer-operator.js";
export const onRequestPost=({request,env})=>flyerPost(request,env,{publicKey:"5b93d3868ed3b372b6b6bea519b7dff31f31362bd3e0b7f6f350fe9179e00519",expiresAt:1798408800});
export const onRequestGet=()=>new Response(null,{status:404,headers:{"cache-control":"no-store"}});
