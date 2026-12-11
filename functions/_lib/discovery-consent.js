import {unblockedPairSql} from "./member-blocking.js";
import {matchingAvailability} from "./free-availability.js";
// Discovery only returns current, opted-in profile fields. A search receipt is not permission.
const visibleSql=`
 SELECT p.member_id id,p.public_name name,p.age_years age,p.city,p.bio,m.identity_status identityStatus
 FROM member_profiles p
 JOIN members m ON m.id=p.member_id
 JOIN member_intents i ON i.member_id=p.member_id AND i.intent_id=? AND i.enabled=1
 WHERE p.member_id<>? AND m.status='active' AND m.adult_assurance_status='passed'
 AND p.visibility='discovery' AND p.permits_invites=1
 AND p.age_years BETWEEN ? AND ?
`;
const fields=({id,name,age,city,bio,identityStatus})=>({id,name,age,city,bio,identityStatus});
export async function eligibleDiscovery(db,{intent,viewer,now,city,state="",area="",minAge,maxAge,freeAvailability=false,blocking=false},receiptIds){
 if(receiptIds&&receiptIds.length===0)return [];
 const availability=matchingAvailability(freeAvailability,intent,now);
 const pair=blocking?" AND "+unblockedPairSql(true,"?","p.member_id"):"";
 const region=state.trim().replace(/\s+state$/i,"");
 const location=(city?" AND LOWER(TRIM(p.city))=LOWER(?)":"")+
  (region?" AND LOWER(TRIM(p.state_region)) IN (LOWER(?),LOWER(?))":"")+
  (area?" AND LOWER(TRIM(p.area))=LOWER(?)":"");
 const args=[intent,viewer,minAge,maxAge,...(city?[city]:[]),...(region?[region,region+" State"]:[]),...(area?[area]:[]),
  ...availability.args,...(blocking?[viewer]:[])];
 const where=receiptIds?" AND p.member_id IN ("+receiptIds.map(()=>"?").join(",")+")":"";
 const found=(await db.prepare(visibleSql+location+" AND "+availability.sql+pair+where+" ORDER BY p.updated_at DESC LIMIT 5").bind(...args,...(receiptIds||[])).all()).results||[];
 if(!receiptIds)return found.map(fields);
 const byId=new Map(found.map(v=>[v.id,fields(v)]));
 return receiptIds.map(id=>byId.get(id)).filter(Boolean);
}
export function receiptMemberIds(value){
 let receipt;
 try{receipt=JSON.parse(value);}catch{return [];}
 if(!Array.isArray(receipt))return [];
 // Older receipts contained profile snapshots. Discard every field but the ID.
 return [...new Set(receipt.slice(0,5).map(row=>typeof row==="string"?row:row?.id)
  .filter(id=>typeof id==="string"&&id.length>0&&id.length<=120))];
}
