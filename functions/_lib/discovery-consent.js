import {unblockedPairSql} from "./member-blocking.js";
import {locationKey} from "../../shared/nigeria-locations.ts";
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
// Only trusted SQL aliases are passed here; the requested names remain bound values.
function normalized(column){
 const base=['-', '/', '.', ',', '’', "'"].reduce((expr,p)=>"replace("+expr+",'"+p.replaceAll("'","''")+"',' ')","coalesce("+column+",'')");
 return "lower(trim(replace(replace(replace("+base+",'  ',' '),'  ',' '),'  ',' ')))";
}
function areaFilter(column,key){
 const text=normalized(column);
 if(key.length<4)return {q:text+"=?",args:[key]};
 return {q:"("+text+"=? OR instr(' '||"+text+"||' ',' '||?||' ')>0 OR (length("+text+")>=4 AND instr(' '||?||' ',' '||"+text+"||' ')>0))",args:[key,key,key]};
}
export async function eligibleDiscovery(db,{intent,viewer,now,city,state="",lga="",area="",minAge,maxAge,freeAvailability=false,blocking=false},receiptIds){
 if(receiptIds&&receiptIds.length===0)return [];
 const availability=matchingAvailability(freeAvailability,intent,now);
 const pair=blocking?" AND "+unblockedPairSql(true,"?","p.member_id"):"";
 const region=state.trim().replace(/\s+state$/i,"");
 const legacyNames=region==="Federal Capital Territory"?["federal capital territory","fct","abuja","abuja fct"]:region?[locationKey(region),locationKey(region+" State")]:[];
 const lgaKey=locationKey(lga);
 const key=locationKey(area);
 const areaFields=key?["p.area","p.city","p.local_government"].map(field=>areaFilter(field,key)):[];
 const location=(city?" AND "+normalized("p.city")+"=?":"")+
  (region?" AND "+normalized("p.state_region")+" IN ("+legacyNames.map(()=>"?").join(",")+")":"")+
  (lgaKey?" AND ("+normalized("p.local_government")+"=? OR (COALESCE(p.local_government,'')='' AND ("+normalized("p.area")+"=? OR "+normalized("p.city")+"=?)))":"")+
  (areaFields.length?" AND ("+areaFields.map(x=>x.q).join(" OR ")+")":"");
 const args=[intent,viewer,minAge,maxAge,...(city?[locationKey(city)]:[]),...legacyNames,...(lgaKey?[lgaKey,lgaKey,lgaKey]:[]),
  ...areaFields.flatMap(x=>x.args),...availability.args,...(blocking?[viewer]:[])];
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
