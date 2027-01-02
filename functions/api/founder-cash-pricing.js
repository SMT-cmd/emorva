import {ApiError,bodyJson,responseError} from "../_lib/auth.js";
import {founderAccess} from "../_lib/founder-access.js";
import {cashCategories,draftEnabled,listDrafts,saveDraft,directPriceSelectionEnabled,currentDirectPriceSelection,selectDirectPrice} from "../_lib/intro-cash-pricing.js";
import {manualIntroAvailable} from "../_lib/paystack-introduction.js";
const reply=data=>Response.json(data,{headers:{"cache-control":"private, no-store"}});
async function owner(request,env){
 if(!draftEnabled(env))throw new ApiError(404,"Cash pricing drafts are unavailable.");
 if(request.headers.has("authorization"))throw new ApiError(401,"Sign in as the founder.");
 const f=await founderAccess(request,env);
 if(!f?.memberId)throw new ApiError(401,"Sign in as the founder.");
 return f.memberId;
}
export async function onRequestGet({request,env}){
 try{await owner(request,env);return reply({categories:cashCategories,versions:await listDrafts(env),externallySelectedVersion:env.EMORVA_BW_INTRO_APPROVED_PRICE_VERSION||null,directSelection:await currentDirectPriceSelection(env),directSelectionEnabled:directPriceSelectionEnabled(env),manualCollectionApproved:manualIntroAvailable(env)});}catch(e){return responseError(e);}
}
export async function onRequestPost({request,env}){
 try{
  const founder=await owner(request,env);
  if(request.headers.get("origin")!==new URL(request.url).origin)throw new ApiError(403,"Use the founder workspace.");
  const data=await bodyJson(request);
  if(data.action==="selectDirectPrice"&&directPriceSelectionEnabled(env))return reply(await selectDirectPrice(env,founder,data));
  if(data.action!=="saveDraft")throw new ApiError(400,"Only saving a pricing draft is supported.");
  return reply({version:await saveDraft(env,founder,data),activated:false});
 }catch(e){return responseError(e);}
}
