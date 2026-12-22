import {bodyJson,responseError} from "../_lib/auth.js";
import {createIntroductionContacts,introductionContactsEnabled} from "../_lib/introduction-contacts.js";
import {memberSession,requireAssured} from "../_lib/member.js";
import {isStandalone,requireWebsiteOrigin} from "../_lib/website-connections.js";

const headers={"cache-control":"private, no-store","referrer-policy":"no-referrer","cross-origin-resource-policy":"same-origin"};
const reply=(body,status=200)=>Response.json(body,{status,headers});
async function handle({request,env},write){
 try{
  requireWebsiteOrigin(request);
  if(!isStandalone(request)||!introductionContactsEnabled(env))
   return write?reply({error:"Contact sharing is unavailable."},404):reply({available:false});
  const member=await memberSession(request,env);
  requireAssured(member);
  const contacts=createIntroductionContacts(env);
  if(!write)return reply(await contacts.get(member.id,new URL(request.url).searchParams.get("introductionId")));
  const {introductionId,share,contacts:details}=await bodyJson(request,800);
  return reply(await contacts.set(member.id,introductionId,share,details));
 }catch(error){
  const result=responseError(error);
  return new Response(result.body,{status:result.status,headers:{...headers,"content-type":"application/json"}});
 }
}
export const onRequestGet=context=>handle(context,false);
export const onRequestPost=context=>handle(context,true);
