import {ApiError,authenticate,bodyJson,responseError} from "../_lib/auth.js";
import {sameOrigin,telegramMember} from "../_lib/telegram-web-session.js";
import {getWebsiteMember} from "../_lib/website-member.js";
import {founderAccess} from "../_lib/founder-access.js";

const headers={"cache-control":"private, no-store, max-age=0","vary":"Cookie, Authorization","referrer-policy":"no-referrer","x-content-type-options":"nosniff"};
const reply=value=>Response.json(value,{headers});
const query=(env,sql,...args)=>env.DB.prepare(sql).bind(...args);
const idOk=id=>typeof id==="string"&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id);
const memberIdOk=id=>typeof id==="string"&&/^[A-Za-z0-9_:-]{1,120}$/.test(id);
const enabled=env=>env.AGENT_PROFILE_REVIEW_ENABLED==="true"&&!!env.DB;
const ready=env=>enabled(env)&&env.MEMBER_BLOCKING_GUARDS_REQUIRED==="true"&&!!env.REVIEW_PHOTOS&&typeof env.PROFILE_MEDIA_SCANNER?.fetch==="function";
const now=()=>Math.floor(Date.now()/1000);
const maxFile=4*1024*1024,maxBody=3*maxFile+32768;
const ownColumns="id,state,created_at AS createdAt,expires_at AS expiresAt,decided_at AS decidedAt";
const pairSafe="NOT EXISTS(SELECT 1 FROM member_block_pairs b WHERE b.member_a=r.member_id AND b.member_b=r.agent_id)";
const assigned="NOT EXISTS(SELECT 1 FROM referral_credit_members l WHERE l.member_id=r.member_id AND l.agent_id<>r.agent_id)";
const eligible="r.state='pending' AND r.expires_at>unixepoch() AND "+pairSafe+" AND "+assigned+
 " AND EXISTS(SELECT 1 FROM members m WHERE m.id=r.member_id AND m.status IN ('pending','active'))"+
 " AND EXISTS(SELECT 1 FROM agent_profile_reviewers a WHERE a.agent_id=r.agent_id)";
function errorReply(error){const r=responseError(error);for(const [k,v] of Object.entries(headers))r.headers.set(k,v);return r;}
async function member(request,env,websiteOnly=false){
 if(!env.DB)throw new ApiError(503,"Account service unavailable.");
 let m=await getWebsiteMember(request,env);
 if(!m&&!websiteOnly&&request.headers.has("authorization"))m=await telegramMember(env,(await authenticate(request,env)).telegramId);
 if(!m||!["pending","active"].includes(m.status))throw new ApiError(401,"Sign in to Emorva.");
 return m;
}
async function founder(request,env){
 if(request.headers.has("authorization"))throw new ApiError(403,"Founder access required.");
 const f=await founderAccess(request,env);
 if(!f?.memberId)throw new ApiError(403,"Founder access required.");
 return f.memberId;
}
async function reviewer(env,id){
 const found=await query(env,"SELECT agent_id FROM agent_profile_reviewers WHERE agent_id=?",id).first();
 if(!found)throw new ApiError(403,"Profile reviewer access is not enabled for this agent.");
}
async function selectAgent(env,id){
 return query(env,"SELECT a.agent_id AS id,a.display_name AS name FROM agent_profile_reviewers a WHERE a.agent_id<>?"+
 " AND NOT EXISTS(SELECT 1 FROM referral_credit_members l WHERE l.member_id=? AND l.agent_id<>a.agent_id)"+
 " AND NOT EXISTS(SELECT 1 FROM member_block_pairs b WHERE b.member_a=? AND b.member_b=a.agent_id)"+
 " ORDER BY (SELECT count(*) FROM agent_profile_reviews r WHERE r.agent_id=a.agent_id AND r.state='pending' AND r.expires_at>unixepoch()),a.agent_id LIMIT 1",id,id,id).first();
}
async function memberState(env,id){
 const [latest,agent,declared]=await Promise.all([
  query(env,"SELECT "+ownColumns+" FROM agent_profile_reviews WHERE member_id=? ORDER BY created_at DESC,rowid DESC LIMIT 1",id).first(),
  selectAgent(env,id),
  query(env,"SELECT 1 AS recorded FROM member_age_declarations WHERE member_id=?",id).first()
 ]);
 if(latest?.state==="pending"&&latest.expiresAt<=now())latest.state="expired";
 return {enabled:true,ready:ready(env),review:latest||null,agent:agent||null,declared:!!declared};
}
async function readForm(request){
 if(Number(request.headers.get("content-length")||0)>maxBody||!request.body)throw new ApiError(413,"Use three pictures up to 4 MB each.");
 const chunks=[];let size=0;const reader=request.body.getReader();
 try{for(;;){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(size>maxBody){await reader.cancel();throw new ApiError(413,"Use three pictures up to 4 MB each.");}chunks.push(part.value);}}finally{reader.releaseLock();}
 try{return await new Response(new Blob(chunks),{headers:{"content-type":request.headers.get("content-type")||""}}).formData();}
 catch{throw new ApiError(400,"The photo submission could not be read.");}
}
function validPhoto(type,b){
 if(type==="image/jpeg")return b[0]===255&&b[1]===216&&b[2]===255&&b[b.length-2]===255&&b[b.length-1]===217;
 if(type==="image/png")return [137,80,78,71,13,10,26,10].every((v,i)=>b[i]===v);
 if(type==="image/webp")return String.fromCharCode(...b.slice(0,4))==="RIFF"&&String.fromCharCode(...b.slice(8,12))==="WEBP";
 return false;
}
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,"0")).join("");
async function erase(env,keys){if(env.REVIEW_PHOTOS&&keys.length)try{await env.REVIEW_PHOTOS.delete(keys);}catch{/* Lifecycle expiration is the final cleanup control. */}}
async function submit(request,env,m){
 if(!ready(env))throw new ApiError(503,"Private photo review is not available yet.");
 const form=await readForm(request);
 if(form.get("consent")!=="true"||form.get("confirmed")!=="true")throw new ApiError(400,"Confirm your age declaration and consent to private agent review.");
 const age=Number(form.get("age"));
 if(!Number.isInteger(age)||age<18||age>99)throw new ApiError(400,"Enter your age in whole years from 18 to 99.");
 const id=String(form.get("requestId")||"");
 if(!idOk(id))throw new ApiError(400,"Use a valid submission reference.");
 const prior=await query(env,"SELECT member_id FROM agent_profile_reviews WHERE id=?",id).first();
 if(prior){if(prior.member_id!==m.id)throw new ApiError(409,"Submission reference unavailable.");return memberState(env,m.id);}
 const latest=await memberState(env,m.id);
 if(latest.review&&["pending","approved","escalated"].includes(latest.review.state))throw new ApiError(409,"Your current review must be resolved before submitting again.");
 const recent=await query(env,"SELECT count(*) AS total FROM agent_profile_reviews WHERE member_id=? AND created_at>unixepoch()-86400",m.id).first();
 if(Number(recent?.total||0)>=3)throw new ApiError(429,"You have reached today's submission limit.");
 const agent=await selectAgent(env,m.id);
 if(!agent||agent.id!==form.get("agentId"))throw new ApiError(409,"Your assigned reviewer has changed or is unavailable. Refresh before submitting.");
 const photos=form.getAll("photo");
 if(photos.length!==3)throw new ApiError(400,"Submit exactly three photographs.");
 const values=[],seen=new Set();
 for(const file of photos){
  if(!(file instanceof File)||!file.size||file.size>maxFile)throw new ApiError(400,"Use three photographs up to 4 MB each.");
  const bytes=new Uint8Array(await file.arrayBuffer());
  if(!validPhoto(file.type,bytes))throw new ApiError(400,"Use a valid JPEG, PNG or WebP photograph.");
  const sha=hex(await crypto.subtle.digest("SHA-256",bytes));
  if(seen.has(sha))throw new ApiError(400,"Take three different photographs.");seen.add(sha);
  const scan=await env.PROFILE_MEDIA_SCANNER.fetch(new Request("https://scanner.internal/v1/scan",{method:"POST",headers:{"content-type":file.type},body:bytes,signal:AbortSignal.timeout(12000)}));
  await scan.body?.cancel();
  if(scan.status===422)throw new ApiError(422,"A photograph could not pass private media screening.");
  if(scan.status!==204)throw new ApiError(503,"Private media screening is unavailable.");
  values.push({bytes,sha,mime:file.type,size:file.size});
 }
 const keys=[],stored=[];
 // Conditional object creation prevents a concurrent replay from overwriting a committed object.
 try{
  for(const [index,v] of values.entries()){
   const slot=index+1,key="profile-review/"+id+"/"+slot;
   const obj=await env.REVIEW_PHOTOS.put(key,v.bytes,{onlyIf:{etagDoesNotMatch:"*"},httpMetadata:{contentType:v.mime}});
   if(!obj)throw new ApiError(409,"This submission is already being saved. Refresh your review status.");
   keys.push(key);
   if(!obj.etag||obj.size!==v.size)throw new ApiError(503,"Could not store a private photograph.");
   stored.push({slot,key,etag:obj.etag,...v});
  }
  await env.DB.batch([
   query(env,"UPDATE agent_profile_reviews SET state='expired',decided_at=unixepoch(),decided_by=member_id WHERE member_id=? AND state='pending' AND expires_at<=unixepoch()",m.id),
   query(env,"INSERT INTO member_age_declarations(member_id) SELECT id FROM members WHERE id=? AND status IN ('pending','active') ON CONFLICT(member_id) DO NOTHING",m.id),
   query(env,"INSERT INTO agent_profile_reviews(id,member_id,agent_id,expires_at) SELECT ?,?,?,unixepoch()+259200 WHERE (SELECT count(*) FROM agent_profile_reviews WHERE member_id=? AND created_at>unixepoch()-86400)<3 AND NOT EXISTS(SELECT 1 FROM agent_profile_reviews WHERE member_id=? AND state IN ('pending','approved','escalated'))",id,m.id,agent.id,m.id,m.id),
   ...stored.map(v=>query(env,"INSERT INTO agent_profile_review_photos(review_id,slot,storage_key,sha256,etag,mime,byte_size) VALUES(?,?,?,?,?,?,?)",id,v.slot,v.key,v.sha,v.etag,v.mime,v.size))
  ]);
 }catch(e){
  const saved=await query(env,"SELECT member_id FROM agent_profile_reviews WHERE id=?",id).first().catch(()=>null);
  if(!saved)await erase(env,keys);
  if(saved?.member_id===m.id)return memberState(env,m.id);
  if(e instanceof ApiError)throw e;
  throw new ApiError(409,"The review could not be submitted. Refresh and try again.");
 }
 return memberState(env,m.id);
}
async function photo(request,env,m,params){
 await reviewer(env,m.id);
 const id=params.get("id"),slot=Number(params.get("slot"));
 if(!idOk(id)||!Number.isInteger(slot)||slot<1||slot>3)throw new ApiError(404,"Photo unavailable.");
 const load=()=>query(env,"SELECT p.storage_key,p.etag,p.mime,p.byte_size,r.member_id FROM agent_profile_review_photos p JOIN agent_profile_reviews r ON r.id=p.review_id WHERE r.id=? AND p.slot=? AND r.agent_id=? AND "+eligible,id,slot,m.id).first();
 const p=await load();if(!p)throw new ApiError(404,"Photo unavailable.");
 const object=await env.REVIEW_PHOTOS.get(p.storage_key,{onlyIf:{etagMatches:p.etag}});
 if(!object?.body||object.etag!==p.etag||object.size!==p.byte_size)throw new ApiError(404,"Photo unavailable.");
 if(!await load()){await object.body.cancel();throw new ApiError(404,"Photo unavailable.");}
 try{const a=await env.DB.batch([
 query(env,"INSERT INTO agent_profile_review_audit(review_id,actor_id,subject_id,event) SELECT r.id,?,r.member_id,'photo_view' FROM agent_profile_reviews r WHERE r.id=? AND r.agent_id=? AND "+eligible,m.id,id,m.id),
 query(env,"INSERT INTO agent_profile_review_reads(review_id,slot,actor_id) SELECT r.id,?,? FROM agent_profile_reviews r WHERE r.id=? AND r.agent_id=? AND "+eligible+" ON CONFLICT(review_id,slot,actor_id) DO NOTHING",slot,m.id,id,m.id)
 ]);if(a[0]?.meta?.changes!==1)throw new ApiError(404,"Photo unavailable.");}
 catch(e){await object.body.cancel();throw e;}
 return new Response(object.body,{headers:{...headers,"content-type":p.mime,"content-length":String(p.byte_size),"content-disposition":"inline","content-security-policy":"default-src 'none'","cross-origin-resource-policy":"same-origin"}});
}
async function founderState(env){
 const rows=await query(env,"SELECT a.agent_id AS id,a.display_name AS name,CASE WHEN v.agent_id IS NOT NULL THEN 1 ELSE 0 END AS qualified,CASE WHEN p.agent_id IS NOT NULL AND p.revoked_at IS NULL THEN 1 ELSE 0 END AS permitted FROM website_verified_credit_agents a LEFT JOIN agent_profile_review_permissions p ON p.agent_id=a.agent_id LEFT JOIN (SELECT m.id AS agent_id FROM members m WHERE m.status='active' AND m.adult_assurance_status='passed' AND NOT EXISTS(SELECT 1 FROM staged_founder_roles f WHERE f.member_id=m.id)) v ON v.agent_id=a.agent_id ORDER BY a.display_name LIMIT 100").all();
 const counts=await query(env,"SELECT CASE WHEN state='pending' AND expires_at<=unixepoch() THEN 'expired' ELSE state END AS state,count(*) AS total FROM agent_profile_reviews GROUP BY 1").all();
 return {enabled:true,ready:ready(env),agents:rows.results||[],counts:counts.results||[]};
}
async function founderChange(request,env,actor){
 const d=await bodyJson(request,1000);
 if(!memberIdOk(d.agentId)||d.agentId===actor||!["grant","revoke"].includes(d.action))throw new ApiError(400,"Choose an agent and review permission.");
 if(d.action==="grant"&&d.trained!==true)throw new ApiError(400,"Confirm the agent has completed privacy and review training.");
 // D1 batch changes permission and audit atomically. The audit INSERT uses changes()
 // from the immediately preceding permission statement on the same transaction.
 const change=d.action==="grant"?query(env,"INSERT INTO agent_profile_review_permissions(agent_id,granted_by) SELECT a.agent_id,? FROM website_verified_credit_agents a JOIN members m ON m.id=a.agent_id WHERE a.agent_id=? AND m.status='active' AND m.adult_assurance_status='passed' AND NOT EXISTS(SELECT 1 FROM staged_founder_roles f WHERE f.member_id=a.agent_id) ON CONFLICT(agent_id) DO UPDATE SET granted_by=excluded.granted_by,granted_at=unixepoch(),revoked_at=NULL WHERE agent_profile_review_permissions.revoked_at IS NOT NULL",actor,d.agentId):query(env,"UPDATE agent_profile_review_permissions SET revoked_at=unixepoch() WHERE agent_id=? AND revoked_at IS NULL",d.agentId);
 const result=await env.DB.batch([change,query(env,"INSERT INTO agent_profile_review_audit(actor_id,subject_id,event) SELECT ?,?,? WHERE changes()=1",actor,d.agentId,d.action)]);
 if(result[0]?.meta?.changes!==1)throw new ApiError(409,"No reviewer permission changed.");
 return founderState(env);
}
export async function onRequestGet({request,env}){
 try{
  if(!enabled(env))return reply({enabled:false});
  const params=new URL(request.url).searchParams,mode=params.get("mode")||"member";
  if(mode==="founder"){await founder(request,env);return reply(await founderState(env));}
  const m=await member(request,env,mode!=="member");
  if(mode==="member")return reply(await memberState(env,m.id));
  if(mode==="agent"){
   await reviewer(env,m.id);
   const rows=await query(env,"SELECT r.id,r.state,r.created_at AS createdAt,r.expires_at AS expiresAt,COALESCE(p.public_name,'Member') AS name FROM agent_profile_reviews r LEFT JOIN member_profiles p ON p.member_id=r.member_id WHERE r.agent_id=? AND "+eligible+" ORDER BY r.created_at LIMIT 50",m.id).all();
   return reply({enabled:true,ready:ready(env),items:rows.results||[]});
  }
  if(mode==="photo"){if(!ready(env))throw new ApiError(503,"Private review unavailable.");return await photo(request,env,m,params);}
  throw new ApiError(400,"Unknown review operation.");
 }catch(e){return errorReply(e);}
}
export async function onRequestPost({request,env}){
 try{
  if(!enabled(env))throw new ApiError(404,"Profile review unavailable.");
  sameOrigin(request);
  const mode=new URL(request.url).searchParams.get("mode")||"member";
  if(mode==="founder")return reply(await founderChange(request,env,await founder(request,env)));
  const m=await member(request,env,mode!=="member");
  if(mode==="member"&&(request.headers.get("content-type")||"").startsWith("multipart/form-data"))return reply(await submit(request,env,m));
  const d=await bodyJson(request,1000);
  if(!idOk(d.id))throw new ApiError(400,"Choose a review.");
  if(mode==="member"&&d.action==="withdraw"){
   const result=await query(env,"UPDATE agent_profile_reviews SET state='withdrawn',decided_at=unixepoch(),decided_by=? WHERE id=? AND member_id=? AND state IN ('pending','approved','escalated')",m.id,d.id,m.id).run();
   if(result.meta?.changes!==1)throw new ApiError(409,"Review is no longer available to withdraw.");
   await erase(env,(await query(env,"SELECT storage_key FROM agent_profile_review_photos WHERE review_id=?",d.id).all()).results.map(x=>x.storage_key));
   return reply(await memberState(env,m.id));
  }
  if(mode==="agent"){
   if(!ready(env))throw new ApiError(503,"Private review unavailable.");
   await reviewer(env,m.id);
   if(!["approved","retake","rejected","escalated"].includes(d.action))throw new ApiError(400,"Choose a review decision.");
   if(d.action==="approved"&&(d.reviewedAll!==true||d.consistent!==true))throw new ApiError(400,"Complete the photo review checklist.");
   const proof=d.action==="approved"?" AND (SELECT count(*) FROM agent_profile_review_reads p WHERE p.review_id=r.id AND p.actor_id=r.agent_id)=3":"";
   const result=await query(env,"UPDATE agent_profile_reviews AS r SET state=?,decided_at=unixepoch(),decided_by=? WHERE r.id=? AND r.agent_id=? AND "+eligible+proof,d.action,m.id,d.id,m.id).run();
   if(result.meta?.changes!==1)throw new ApiError(409,"This review is no longer assigned or pending.");
   await erase(env,(await query(env,"SELECT storage_key FROM agent_profile_review_photos WHERE review_id=?",d.id).all()).results.map(x=>x.storage_key));
   return reply({ok:true,state:d.action});
  }
  throw new ApiError(400,"Unknown review operation.");
 }catch(e){return errorReply(e);}
}
