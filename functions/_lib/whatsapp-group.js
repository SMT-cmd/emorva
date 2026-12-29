import {ApiError,bodyJson,responseError} from "./auth.js";
import {sameOrigin} from "./telegram-web-session.js";
const fallback="https://t.me/EmorvaSupport?text="+encodeURIComponent("Hello Emorva, please send me the official WhatsApp group invite.");
const headers={"cache-control":"private, no-store","referrer-policy":"no-referrer","x-robots-tag":"noindex, nofollow"};
export function inviteUrl(raw){
 if(typeof raw!=="string"||raw.length>512)return null;
 const match=/^https:\/\/chat\.whatsapp\.com\/([a-zA-Z0-9_-]{16,64})\/?(?:\?[^\s#]*)?$/i.exec(raw.trim());
 return match?"https://chat.whatsapp.com/"+match[1]:null;
}
export async function whatsapp({env,request},access){
 try{
  const post=request.method==="POST";
  if(!post&&!["GET","HEAD"].includes(request.method))throw new ApiError(405,"Method not allowed.");
  const manage=post||new URL(request.url).searchParams.has("manage");
  if(post)sameOrigin(request);
  if(manage&&!(await access(request,env))?.memberId)throw new ApiError(403,"Founder sign-in required.");
  if(post){
   const body=await bodyJson(request,1200);
   const url=body.remove===true?null:inviteUrl(body.invite);
   if(!url&&body.remove!==true)throw new ApiError(400,"Paste a WhatsApp group invite starting with https://chat.whatsapp.com/");
   if(!Number.isSafeInteger(body.revision))throw new ApiError(400,"Refresh the current link first.");
   const result=await env.DB.prepare("UPDATE emorva_whatsapp_group SET invite=?,revision=revision+1,updated_at=unixepoch() WHERE id=1 AND revision=?").bind(url,body.revision).run();
   if(!result.meta.changes)throw new ApiError(409,"The link changed in another tab. Reload the setting before saving.");
  }
  const row=await env.DB.prepare("SELECT invite,revision FROM emorva_whatsapp_group WHERE id=1").bind().first();
  if(!row)throw new ApiError(503,"Group settings unavailable.");
  const invite=inviteUrl(row.invite);
  if(manage)return Response.json({invite,revision:row.revision},{headers});
  return new Response(null,{status:302,headers:{...headers,location:invite||fallback}});
 }catch(e){return responseError(e)}
}
