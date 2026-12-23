import {CATALOG} from "./catalog.js";
import {ApiError} from "./auth.js";

const versionPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
export const cashCategories=CATALOG.filter(i=>i.group!=="Adult Connections").map(({id,label})=>({id,label}));
const allowed=new Set(cashCategories.map(x=>x.id));
export const draftEnabled=env=>env.EMORVA_CASH_PRICING_DRAFTS_ENABLED==="true";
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
// No general UI setting can select the payable version. External review must
// select the immutable version; independently matched provider route is required.
export async function approvedCashPrice(env,eligibility){
 const id=env.EMORVA_BW_INTRO_APPROVED_PRICE_VERSION;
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
