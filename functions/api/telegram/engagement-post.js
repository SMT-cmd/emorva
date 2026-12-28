import {engagementPost} from '../../_lib/telegram-engagement-operator.js';
export const onRequestPost=({request,env})=>engagementPost(request,env,{publicKey:'8615fd9e0734dc95fc0b3bb50571be3082c4cc6c9bf158694a14d4fa0f44f6ea',expiresAt:1799362800});
export const onRequestGet=()=>new Response(null,{status:404,headers:{'cache-control':'no-store'}});
