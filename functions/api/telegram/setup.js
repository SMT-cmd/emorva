import { telegramSetup } from "../../_lib/telegram-setup.js";
export function onRequestPost({request,env}) { return telegramSetup(request,env); }
export function onRequestGet(){ return new Response(null,{status:404,headers:{"cache-control":"no-store"}}); }
