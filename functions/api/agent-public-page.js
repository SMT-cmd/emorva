import {ApiError,bodyJson,responseError} from "../_lib/auth.js";
import {sameOrigin} from "../_lib/telegram-web-session.js";
import {getWebsiteMember} from "../_lib/website-member.js";
import {agentSlugStatus,claimAgentSlug} from "../_lib/agent-public-pages.js";

const headers={"cache-control":"private, no-store","vary":"Cookie","referrer-policy":"no-referrer"};
const reply=value=>Response.json(value,{headers});
function failure(error){const r=responseError(error);for(const [k,v] of Object.entries(headers))r.headers.set(k,v);return r}
async function principal(request,env){
 const member=await getWebsiteMember(request,env);
 if(!member||member.status!=="active")throw new ApiError(403,"Sign in as an active agent.");
 return member.id;
}
export async function onRequestGet({request,env}){
 try{return reply(await agentSlugStatus(env,await principal(request,env)))}catch(e){return failure(e)}
}
export async function onRequestPost({request,env}){
 try{sameOrigin(request);const id=await principal(request,env),body=await bodyJson(request,512);
 return reply(await claimAgentSlug(env,id,body.slug,body.consent))}catch(e){return failure(e)}
}
