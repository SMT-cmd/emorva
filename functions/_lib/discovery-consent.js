import {introTelegramSql} from "./intro-telegram.js";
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
export async function eligibleDiscovery(db,{intent,viewer,now,city,state="",lga="",area="",minAge,maxAge,gender="any",freeAvailability=false,blocking=false,pool="explore",telegramRequired=false,network=false,browseOffset=null},receiptIds){
 if(receiptIds&&receiptIds.length===0)return [];
 if(!["any","female","male","nonbinary"].includes(gender))return [];
 // Old installs may not yet have the referral ledger. An own-agent search
 // must fail closed, never fall back to the wider pool.
 let agency="";
 if(network){
  if(!["own_agent","cross_agent"].includes(pool))return [];
  agency=" AND EXISTS(SELECT 1 FROM staged_agent_network_assignments a JOIN staged_agent_network_assignments b ON b.member_id=p.member_id WHERE a.member_id=? AND a.agent_id"+(pool==="own_agent"?"=":"<>")+"b.agent_id)";
 }else if(pool==="own_agent"){
  const installed=await db.prepare("SELECT count(*) n FROM sqlite_master WHERE type='table' AND name IN ('referral_credit_members','referral_credit_agents')").bind().first();
  if(installed?.n!==2)return [];
  agency=` AND EXISTS (SELECT 1 FROM referral_credit_members viewer_link
    JOIN referral_credit_agents a ON a.agent_id=viewer_link.agent_id AND a.state='active'
    JOIN members agent ON agent.id=a.agent_id AND agent.status='active'
    JOIN referral_credit_members candidate_link ON candidate_link.member_id=p.member_id AND candidate_link.agent_id=a.agent_id
    WHERE viewer_link.member_id=?)`;
 }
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
  (areaFields.length?" AND ("+areaFields.map(x=>x.q).join(" OR ")+")":"")+(gender==="any"?"":" AND p.gender=?");
 const browse=Number.isSafeInteger(browseOffset)&&browseOffset>=0&&freeAvailability&&blocking&&!receiptIds&&!network&&pool==="explore";
 const sql=browse?visibleSql.replace("JOIN member_intents i ON i.member_id=p.member_id AND i.intent_id=? AND i.enabled=1","").replace("WHERE p.member_id<>?", "WHERE EXISTS(SELECT 1 FROM member_intents i WHERE i.member_id=p.member_id AND i.enabled=1) AND p.member_id<>?"):visibleSql;
 const args=[...(browse?[]:[intent]),viewer,minAge,maxAge,...(city?[locationKey(city)]:[]),...legacyNames,...(lgaKey?[lgaKey,lgaKey,lgaKey]:[]),
  ...areaFields.flatMap(x=>x.args),...(gender==="any"?[]:[gender]),...availability.args,...(blocking?[viewer]:[]),...(agency?[viewer]:[])];
 const where=receiptIds?" AND p.member_id IN ("+receiptIds.map(()=>"?").join(",")+")":"";
 const found=(await db.prepare(sql+location+" AND "+availability.sql+pair+agency+(telegramRequired?" AND "+introTelegramSql("m"):"")+where+(browse?" ORDER BY p.updated_at DESC,p.member_id LIMIT 13 OFFSET ?":" ORDER BY p.updated_at DESC LIMIT 5")).bind(...args,...(browse?[browseOffset]:receiptIds||[])).all()).results||[];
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

// The optional marker has no member ID, so existing safe report/block readers
// ignore it. Old receipts are always from the original broad search.
export function discoveryReceiptPool(value){
 try{
  const items=JSON.parse(value);
  return Array.isArray(items)&&["own_agent","cross_agent"].includes(items.at(-1)?.searchPool)?items.at(-1).searchPool:"explore";
 }catch{return "explore";}
}
export function discoveryReceiptGender(value){
 try{const gender=JSON.parse(value).at(-1)?.gender;return ["female","male","nonbinary"].includes(gender)?gender:"any";}catch{return "any";}
}
export function discoveryReceiptJson(matches,pool,network=false,gender="any"){
 const ids=matches.map(match=>match.id);
 const extras=gender==="any"?{}:{gender};
 return JSON.stringify(network?[...ids,{searchPool:pool,networkVersion:1,...extras}]:pool==="own_agent"||gender!=="any"?[...ids,{searchPool:pool,...extras}]:ids);
}
