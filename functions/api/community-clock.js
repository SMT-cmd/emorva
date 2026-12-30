import {tick} from "../_lib/community-scheduler.js";
import {query} from "../_lib/community.js";
export async function onRequestPost({request,env}){
 const token=request.headers.get("x-community-clock");
 if(!token||token.length!==72)return new Response(null,{status:403});
 const proof=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token))),b=>b.toString(16).padStart(2,"0")).join("");
 if(!(await query(env,"DELETE FROM community_clock WHERE proof=? AND expires>=unixepoch()",proof).run()).meta.changes)return new Response(null,{status:403});
 if(request.headers.get("x-start-private-timer")==="yes"){
  const ready=await env.COMMUNITY_TIMER.fetch("https://timer/health");
  if(!ready.ok)return new Response(null,{status:503});
  return Response.json(await ready.json());
 }
 await tick(env);
 await query(env,"INSERT OR REPLACE INTO community_log(slot,at,state) VALUES('heartbeat',unixepoch(),'ok')").run();
 return new Response(null,{status:204});
}