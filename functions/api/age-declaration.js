import {ageFlowEnabled} from "../_lib/age-environment.js";
import {ApiError,authenticate,bodyJson,responseError} from "../_lib/auth.js";
import {sameOrigin,telegramMember} from "../_lib/telegram-web-session.js";
import {getWebsiteMember} from "../_lib/website-member.js";

const headers={"cache-control":"private, no-store","vary":"Cookie, Authorization","referrer-policy":"no-referrer"};
const reply=recorded=>Response.json({recorded},{headers});
const fail=error=>{
 const response=responseError(error);
 for(const [name,value] of Object.entries(headers))response.headers.set(name,value);
 return response;
};

async function member(request,env){
 if(!env.DB)throw new ApiError(503,"Account service unavailable.");
 const current=request.headers.has("authorization")
  ?await telegramMember(env,(await authenticate(request,env)).telegramId)
  :await getWebsiteMember(request,env);
 if(!current||!["pending","active"].includes(current.status))throw new ApiError(401,"Sign in to Emorva first.");
 return current;
}
const hasDeclaration=(db,id)=>db.prepare("SELECT 1 AS recorded FROM member_age_declarations WHERE member_id=?").bind(id).first();

export async function onRequestGet({request,env}){
 try{
  if(!ageFlowEnabled(env))return Response.json({enabled:false},{headers});
  const current=await member(request,env);
  return reply(!!await hasDeclaration(env.DB,current.id));
 }catch(error){return fail(error);}
}

export async function onRequestPost({request,env}){
 try{
  if(!ageFlowEnabled(env))throw new ApiError(404,"Age declaration unavailable.");
  sameOrigin(request);
  const current=await member(request,env);
  const {age,confirmed}=await bodyJson(request,500);
  if(!Number.isInteger(age)||age<18||age>99)throw new ApiError(400,"Enter your age in whole years, from 18 to 99.");
  if(confirmed!==true)throw new ApiError(400,"Tick the checkbox to confirm you’re 18 or older.");
  await env.DB.prepare(`INSERT INTO member_age_declarations(member_id)
    SELECT id FROM members WHERE id=? AND status IN ('pending','active')
    ON CONFLICT(member_id) DO NOTHING`).bind(current.id).run();
  if(!await hasDeclaration(env.DB,current.id))throw new ApiError(409,"The declaration couldn’t be saved on this account.");
  return reply(true);
 }catch(error){return fail(error);}
}
