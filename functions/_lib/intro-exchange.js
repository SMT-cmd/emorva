import {ApiError} from "./auth.js";
import {interactionOpenSql,unblockedPairSql} from "./member-blocking.js";

export const introExchangeEnabled=env=>env.WEBSITE_INTRO_EXCHANGE_ENABLED==="true"&&env.MEMBER_BLOCKING_GUARDS_REQUIRED==="true";
export const markedIntro=alias=>"EXISTS (SELECT 1 FROM staged_intro_exchanges x WHERE x.connection_id="+alias+".id)";
export const validIntroId=id=>typeof id==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id);
const adult=col=>"EXISTS (SELECT 1 FROM members m WHERE m.id="+col+" AND m.status='active' AND m.adult_assurance_status='passed')";
const current=markedIntro("i")+" AND julianday(i.expires_at)>julianday('now') AND "+
 interactionOpenSql(true,"i.id")+" AND "+unblockedPairSql(true,"i.requester_id","i.recipient_id")+" AND "+adult("i.requester_id")+" AND "+adult("i.recipient_id");

// Do not echo free-form bios, handles, numbers or links in the intro packet.
function safeText(value,max){
 if(typeof value!=="string")return null;
 const trimmed=value.trim().normalize("NFC");
 return trimmed.length<=max&&/^[\p{L}\p{M}][\p{L}\p{M} '’-]*$/u.test(trimmed)?trimmed:null;
}
export function safeIntroDetails(details){
 return details?{name:safeText(details.name,40),age:Number.isInteger(details.age)&&details.age>=18&&details.age<=99?details.age:null,city:safeText(details.city,60),region:safeText(details.region,60)}:null;
}
export async function readIntroExchange(db,id,memberId){
 const pair=await db.prepare("SELECT i.state,i.requester_id,i.recipient_id,"+
  "EXISTS(SELECT 1 FROM staged_intro_final_consents c WHERE c.connection_id=i.id AND c.member_id=?) AS confirmed "+
  "FROM introduction_requests i WHERE i.id=? AND ? IN(i.requester_id,i.recipient_id) AND "+current+
  " AND i.state IN ('requested','both_accepted','pending_payment','completed')").bind(memberId,id,memberId).first();
 if(!pair)return null;
 const received=memberId===pair.recipient_id;
 const peer=received?pair.requester_id:pair.recipient_id;
 // The recipient can see the sender's introduction after their express request.
 // The sender cannot see the recipient's packet until the recipient reciprocates.
 const details=received||pair.state!=="requested"?await db.prepare("SELECT p.public_name AS name,p.age_years AS age,p.city,p.state_region AS region "+
  "FROM member_profiles p JOIN introduction_requests i ON i.id=? WHERE p.member_id=? AND "+current+
  " AND ((i.requester_id=p.member_id AND i.recipient_id=?) OR (i.recipient_id=p.member_id AND i.requester_id=? AND i.state<>'requested'))"+
  " AND i.state IN ('requested','both_accepted','pending_payment','completed')").bind(id,peer,memberId,memberId).first():null;
 return {state:pair.state,confirmed:pair.confirmed===1,details:safeIntroDetails(details)};
}
export async function confirmIntroExchange(db,id,memberId){
 const insert=db.prepare("INSERT OR IGNORE INTO staged_intro_final_consents(connection_id,member_id) "+
  "SELECT i.id,? FROM introduction_requests i WHERE i.id=? AND ? IN(i.requester_id,i.recipient_id) "+
  "AND i.state='both_accepted' AND i.requester_approved_at IS NOT NULL AND i.recipient_approved_at IS NOT NULL AND "+current).bind(memberId,id,memberId);
 const update=db.prepare("UPDATE introduction_requests AS i SET state='pending_payment' WHERE i.id=? AND ? IN(i.requester_id,i.recipient_id) "+
  "AND i.state='both_accepted' AND "+current+
  " AND EXISTS(SELECT 1 FROM staged_intro_final_consents c WHERE c.connection_id=i.id AND c.member_id=i.requester_id)"+
  " AND EXISTS(SELECT 1 FROM staged_intro_final_consents c WHERE c.connection_id=i.id AND c.member_id=i.recipient_id)").bind(id,memberId);
 await db.batch([insert,update]);
 const result=await readIntroExchange(db,id,memberId);
 if(!result?.confirmed)throw new ApiError(409,"Both people must first express interest.");
 return result;
}
