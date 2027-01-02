import {agentReleaseEnv} from "./agent-release-config.js";
import {ApiError} from "./auth.js";
import {interactionOpenSql,unblockedPairSql} from "./member-blocking.js";
import {checkPhone,seal,unseal} from "./private.js";
import {websiteConnectionsTracked,websiteRow} from "./website-connections.js";

export const introductionContactsEnabled=env=>env.WEBSITE_INTRODUCTION_CONTACTS_V1_ENABLED==="true"&&
 websiteConnectionsTracked(env)&&env.MEMBER_BLOCKING_GUARDS_REQUIRED==="true";
export const validIntroductionId=id=>typeof id==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id);

function handle(value,pattern,label){
 const clean=value.trim().replace(/^@/,"");
 if(!pattern.test(clean))throw new ApiError(400,"Enter a "+label+" username, not a link.");
 return clean;
}
export function normalizeIntroductionContacts(raw){
 if(!raw||Array.isArray(raw)||typeof raw!=="object")throw new ApiError(400,"Choose which contacts to share.");
 const contacts={};
 for(const [key,value] of Object.entries(raw)){
  if(!["telegram","whatsapp","snapchat"].includes(key)||typeof value!=="string"||value.length>64)
   throw new ApiError(400,"Only Telegram, WhatsApp and Snapchat details can be shared.");
  if(!value.trim())continue;
  contacts[key]=key==="whatsapp"?checkPhone(value):
   key==="telegram"?handle(value,/^[A-Za-z0-9_]{3,32}$/,"Telegram"):
   handle(value,/^[A-Za-z][A-Za-z0-9._-]{1,13}[A-Za-z0-9]$/,"Snapchat");
 }
 if(!Object.keys(contacts).length)throw new ApiError(400,"Enter at least one contact detail to share.");
 return contacts;
}

const active=col=>"EXISTS(SELECT 1 FROM members m WHERE m.id="+col+" AND m.status='active' AND m.adult_assurance_status='passed')";
const final=col=>"EXISTS(SELECT 1 FROM staged_intro_final_consents f WHERE f.connection_id=i.id AND f.member_id="+col+")";
const eligible=[
 websiteRow("i"),
 "EXISTS(SELECT 1 FROM staged_intro_exchanges x WHERE x.connection_id=i.id)",
 "i.requester_approved_at IS NOT NULL AND i.recipient_approved_at IS NOT NULL",
 active("i.requester_id"),active("i.recipient_id"),final("i.requester_id"),final("i.recipient_id"),
 "julianday(i.expires_at)>julianday('now')",
 interactionOpenSql(true,"i.id"),unblockedPairSql(true,"i.requester_id","i.recipient_id"),
].join(" AND ");

// Ledger proof stays separate from the request label. A joint checkout requires
// the recipient debit linked to the same finder charge, for the exact agreed amounts.
const unreversed="NOT EXISTS(SELECT 1 FROM staged_web_connection_spends s JOIN staged_web_credit_reversals r ON r.spend_id=s.id WHERE s.connection_id=i.id)";
const legacySettled="i.state='completed' AND "+unreversed+" AND EXISTS("+
 "SELECT 1 FROM staged_web_connection_spends s LEFT JOIN staged_website_joint_checkout j ON j.connection_id=s.connection_id"+
 " WHERE s.connection_id=i.id AND s.payer_id=i.requester_id AND s.units>0"+
 " AND (j.connection_id IS NULL OR (s.units=j.finder_units AND EXISTS("+
 "SELECT 1 FROM staged_website_joint_peer_spends p WHERE p.finder_spend_id=s.id AND p.payer_id=i.recipient_id"+
 " AND p.units=j.finder_units-j.finder_units/5 AND p.units>0))))";
// A verified external receipt is separate from the legacy credit ledger.
function paidSql(env){
 const buildWaveReads=env.EMORVA_BW_INTRO_CHECKOUT==="enabled"||env.EMORVA_BW_INTRO_READS==="enabled";
 const proofs=[legacySettled];
 if(buildWaveReads)proofs.push("i.state='completed' AND EXISTS(SELECT 1 FROM staged_intro_build_wave_orders o WHERE o.connection_id=i.id AND o.payer_id=i.requester_id AND o.state='success' AND o.order_id IS NOT NULL AND o.released_at IS NOT NULL)");
 if(env.EMORVA_PAYSTACK_INTRO_SCHEMA==="ready")proofs.push("i.state='completed' AND EXISTS(SELECT 1 FROM staged_intro_paystack_orders o WHERE o.connection_id=i.id AND o.payer_id=i.requester_id AND o.state='success' AND o.provider_transaction_id IS NOT NULL AND o.paid_ms IS NOT NULL AND o.verified_ms IS NOT NULL AND o.released_at IS NOT NULL)");
 if(agentReleaseEnv(env,"EMORVA_PAYSTACK_INTRO_MANUAL_SCHEMA")==="ready")proofs.push("i.state='completed' AND EXISTS(SELECT 1 FROM staged_intro_manual_orders o WHERE o.connection_id=i.id AND o.payer_id=i.requester_id AND o.state='success' AND o.provider_transaction_id IS NOT NULL AND o.paid_ms IS NOT NULL AND o.verified_ms IS NOT NULL AND o.released_at IS NOT NULL)");
 if(env.EMORVA_DIRECT_FOUNDER_SCHEMA==="ready")proofs.push("i.state='completed' AND EXISTS(SELECT 1 FROM staged_intro_direct_founder_releases r WHERE r.connection_id=i.id AND r.payer_id=i.requester_id AND r.released_at IS NOT NULL)");
 return "("+proofs.map(p=>"("+p+")").join(" OR ")+")";
}
const participant="i.id=? AND ? IN (i.requester_id,i.recipient_id)";
const table="staged_intro_contact_bundles";
const hidden=()=>({available:false});

export function createIntroductionContacts(env){
 const settled=paidSql(env);
 const ready=eligible+" AND ((i.state='pending_payment' AND "+unreversed+") OR ("+settled+"))";
 const sql=(q,...values)=>env.DB.prepare(q).bind(...values);
 const read=(memberId,id)=>sql(
  "SELECT i.state,peer.member_id AS peer_id,mine.value_encrypted AS my_value,mine.value_iv AS my_iv,"+
  " peer.value_encrypted AS their_value,peer.value_iv AS their_iv FROM introduction_requests i"+
  " LEFT JOIN "+table+" mine ON mine.connection_id=i.id AND mine.member_id=?"+
  " LEFT JOIN "+table+" peer ON peer.connection_id=i.id AND mine.member_id IS NOT NULL"+
  " AND peer.member_id=CASE WHEN mine.member_id=i.requester_id THEN i.recipient_id ELSE i.requester_id END"+
  " AND ("+settled+") WHERE "+participant+" AND "+ready,memberId,id,memberId).first();
 async function open(row,prefix,expectedOwner,id){
  const encrypted=row[prefix+"_value"];
  if(!encrypted)return null;
  // Bind encrypted contents to the author and introduction; a swapped DB row is unusable.
  let payload;
  try{
   payload=JSON.parse(await unseal(env,encrypted,row[prefix+"_iv"]));
   if(payload?.id!==id||payload.memberId!==expectedOwner)throw new Error();
   return normalizeIntroductionContacts(payload.contacts);
  }catch{throw new ApiError(503,"Unable to open private contact details.");}
 }
 const unchanged=(a,b,prefix)=>a[prefix+"_value"]===b[prefix+"_value"]&&a[prefix+"_iv"]===b[prefix+"_iv"];
 function assertId(id){if(!validIntroductionId(id))throw new ApiError(400,"Choose a valid introduction.");}
 return {
  async get(memberId,id){
   if(!introductionContactsEnabled(env))return hidden();
   assertId(id);
   const first=await read(memberId,id);
   if(!first)return hidden();
   if(!first.my_value)return {available:true,state:first.state,own:null,peer:null};
   const own=await open(first,"my",memberId,id);
   const peer=await open(first,"their",first.peer_id,id);
   // Re-read after decryption to discard results after a racing block or withdrawal.
   const latest=await read(memberId,id);
   if(!latest)return hidden();
   const sameOwn=unchanged(first,latest,"my");
   return {available:true,state:latest.state,own:sameOwn?own:null,peer:sameOwn&&unchanged(first,latest,"their")?peer:null};
  },
  async set(memberId,id,share,raw){
   if(!introductionContactsEnabled(env))throw new ApiError(404,"Contact sharing is unavailable.");
   assertId(id);
   if(typeof share!=="boolean")throw new ApiError(400,"Choose whether to share contacts.");
   if(!share){
    // Withdrawal is deliberately idempotent and still works if the peer has stopped being eligible.
    await sql("DELETE FROM "+table+" WHERE connection_id=? AND member_id=?",id,memberId).run();
    return {shared:false};
   }
   const contacts=normalizeIntroductionContacts(raw);
   const protectedValue=await seal(env,JSON.stringify({id,memberId,contacts}));
   const changed=await sql("INSERT INTO "+table+
    " (connection_id,member_id,value_encrypted,value_iv)"+
    " SELECT i.id,?,?,? FROM introduction_requests i WHERE "+participant+" AND "+ready+
    " ON CONFLICT(connection_id,member_id) DO UPDATE SET value_encrypted=excluded.value_encrypted,"+
    " value_iv=excluded.value_iv,shared_at=datetime('now')",
    memberId,protectedValue.encrypted,protectedValue.iv,id,memberId).run();
   if(changed.meta?.changes!==1)throw new ApiError(404,"Contact sharing is unavailable.");
   return {shared:true};
  },
 };
}
