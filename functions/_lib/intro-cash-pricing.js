import {agentReleaseEnv} from "./agent-release-config.js";
import {CATALOG} from "./catalog.js";
import {ApiError} from "./auth.js";

const versionPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
export const cashCategories=CATALOG.filter(i=>i.group!=="Adult Connections").map(({id,label})=>({id,label}));
const allowed=new Set(cashCategories.map(x=>x.id));
export const draftEnabled=env=>env.EMORVA_CASH_PRICING_DRAFTS_ENABLED==="true";
export const directPriceSelectionReady=env=>agentReleaseEnv(env,"EMORVA_DIRECT_PRICE_SELECTION_SCHEMA")==="ready";
export const directPriceSelectionEnabled=env=>directPriceSelectionReady(env)&&agentReleaseEnv(env,"EMORVA_DIRECT_PRICE_SELECTION_ENABLED")==="true"&&env.EMORVA_DIRECT_CONNECTIONS_ENABLED==="true"&&env.EMORVA_PAYSTACK_INTRO_COLLECTION==="approved";
const amount=x=>Number.isSafeInteger(x)&&x>0&&x<=1000000000;
export function validateDraft(data){
 const {id,intents,sameTotalMinor,sameAgentMinor,crossTotalMinor,crossRequesterMinor,crossRecipientMinor}=data??{};
 if(typeof id!=="string"||!versionPattern.test(id)||!Array.isArray(intents)||!intents.length||intents.length>allowed.size||
  intents.some(i=>!allowed.has(i))||new Set(intents).size!==intents.length||
  ![sameTotalMinor,sameAgentMinor,crossTotalMinor,crossRequesterMinor,crossRecipientMinor].every(amount)||
  sameAgentMinor>=sameTotalMinor||crossTotalMinor<sameTotalMinor||crossRequesterMinor+crossRecipientMinor>=crossTotalMinor)
  throw new ApiError(400,"Choose approved categories and valid whole-kobo amounts. Each allocation and platform remainder must be positive.");
 return {id,intents:[...intents].sort(),sameTotalMinor,sameAgentMinor,crossTotalMinor,crossRequesterMinor,crossRecipientMinor};
}
const shape=row=>row?{id:row.id,intents:JSON.parse(row.intents_json),sameTotalMinor:row.same_total_minor,sameAgentMinor:row.same_agent_minor,
 crossTotalMinor:row.cross_total_minor,crossRequesterMinor:row.cross_requester_minor,crossRecipientMinor:row.cross_recipient_minor,
 createdAt:row.created_at,createdBy:row.created_by}:null;
const table="staged_intro_cash_pricing_versions";
export async function listDrafts(env){
 const rows=await env.DB.prepare("SELECT * FROM "+table+" ORDER BY created_at DESC,id DESC LIMIT 20").bind().all();
 return rows.results.map(shape);
}
export async function saveDraft(env,founder,data){
 const p=validateDraft(data);
 await env.DB.prepare("INSERT OR IGNORE INTO "+table+" (id,created_by,intents_json,same_total_minor,same_agent_minor,cross_total_minor,cross_requester_minor,cross_recipient_minor) VALUES(?,?,?,?,?,?,?,?)")
  .bind(p.id,founder,JSON.stringify(p.intents),p.sameTotalMinor,p.sameAgentMinor,p.crossTotalMinor,p.crossRequesterMinor,p.crossRecipientMinor).run();
 const row=shape(await env.DB.prepare("SELECT * FROM "+table+" WHERE id=?").bind(p.id).first());
 if(!row||row.createdBy!==founder||Object.entries(p).some(([k,v])=>JSON.stringify(row[k])!==JSON.stringify(v)))
  throw new ApiError(409,"This version was already saved with other terms. Start a new draft.");
 return row;
}
const selectionTable="staged_intro_direct_price_selections";
const selectionShape=row=>row?{actionId:row.action_id,versionId:row.version_id,selectedAt:row.selected_at}:null;
export async function currentDirectPriceSelection(env){
 if(!directPriceSelectionReady(env))return null;
 return selectionShape(await env.DB.prepare("SELECT action_id,version_id,selected_at FROM "+selectionTable+" ORDER BY seq DESC LIMIT 1").bind().first());
}
export async function selectDirectPrice(env,founder,data){
 if(!directPriceSelectionEnabled(env))throw new ApiError(404,"Selecting direct pricing is unavailable.");
 if(data?.confirmSelection!==true||!versionPattern.test(data.actionId||"")||!versionPattern.test(data.versionId||"")||!(data.expectedPrior===null||versionPattern.test(data.expectedPrior||"")))throw new ApiError(400,"Confirm the exact price version and current selection.");
 const row=shape(await env.DB.prepare("SELECT * FROM "+table+" WHERE id=?").bind(data.versionId).first());
 if(!row||row.crossTotalMinor-row.sameTotalMinor!==200000)throw new ApiError(400,"Cross-network connection pricing must include exactly ₦2,000 extra.");
 const read=()=>env.DB.prepare("SELECT action_id,version_id,selected_by,prior_action_id,selected_at FROM "+selectionTable+" WHERE action_id=?").bind(data.actionId).first();
 let prior=await read();
 if(!prior){
  try{await env.DB.prepare("INSERT INTO "+selectionTable+"(action_id,version_id,selected_by,prior_action_id) VALUES (?,?,?,?)").bind(data.actionId,row.id,founder,data.expectedPrior).run();}
  catch{prior=await read();if(!prior)throw new ApiError(409,"The selected price changed. Refresh and confirm the new selection.");}
  if(!prior)prior=await read();
 }
 if(!prior||prior.version_id!==row.id||prior.selected_by!==founder||prior.prior_action_id!==data.expectedPrior)throw new ApiError(409,"This selection request was already used. Refresh to check the active price.");
 return {selection:selectionShape(prior),current:await currentDirectPriceSelection(env),version:row};
}
// Direct checkout chooses the owner-approved immutable DB version when its schema
// is installed; never fall back to a legacy config if the direct selection is empty.
// Build Wave retains its own reviewed deployment-selected version.
export async function approvedCashPrice(env,eligibility){
 const id=env.EMORVA_DIRECT_CONNECTIONS_ENABLED==="true"&&directPriceSelectionReady(env)?(await currentDirectPriceSelection(env))?.versionId:env.EMORVA_BW_INTRO_APPROVED_PRICE_VERSION;
 if(!eligibility?.requester_agent||!eligibility?.recipient_agent||!versionPattern.test(id||"")||!allowed.has(eligibility.intent_id))return null;
 const row=shape(await env.DB.prepare("SELECT * FROM "+table+" WHERE id=?").bind(id).first());
 if(!row||!row.intents.includes(eligibility.intent_id))return null;
 const same=eligibility.requester_agent===eligibility.recipient_agent;
 const amount=same?row.sameTotalMinor:row.crossTotalMinor;
 const requesterAgentAmountMinor=same?row.sameAgentMinor:row.crossRequesterMinor;
 const recipientAgentAmountMinor=same?0:row.crossRecipientMinor;
 return {pricingVersion:id,splitKind:same?"same_agent":"cross_agent",amount,requesterAgentAmountMinor,recipientAgentAmountMinor,
  platformAmountMinor:amount-requesterAgentAmountMinor-recipientAgentAmountMinor};
}
