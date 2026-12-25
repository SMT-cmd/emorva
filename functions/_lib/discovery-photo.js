import {ApiError} from "./auth.js";
import {memberMediaEnabled,validMediaId} from "./member-media.js";
import {agentNetworkEnabled,requireAgentNetwork,networkReceipt} from "./agent-network.js";
import {eligibleDiscovery,receiptMemberIds,discoveryReceiptPool} from "./discovery-consent.js";
import {introTelegramRequired} from "./intro-telegram.js";
import {getIntent} from "./catalog.js";

const limit=4*1024*1024;
const cleanMime="image/webp";
const types=new Set(["image/png","image/jpeg","image/webp"]);
const source=" FROM staged_website_preview_choice c JOIN profile_media p ON p.id=c.media_id AND p.member_id=c.member_id";
const scoped="p.storage_key=p.member_id||'/discover/'||p.id AND p.media_type='photo' AND p.audience='hidden' AND p.telegram_file_id IS NULL AND p.withdrawn_at IS NULL";
const reviewed=" JOIN staged_member_media_scans s ON s.media_id=p.id JOIN staged_media_moderation_audit a ON a.media_id=p.id AND a.status='approved' AND a.reviewed_etag=s.storage_etag";
const approved="p.moderation_status='approved' AND p.mime_type='image/webp' AND p.size_bytes BETWEEN 1 AND "+limit;
const query="SELECT p.id,p.member_id,p.storage_key,p.size_bytes,s.storage_etag"+source+reviewed+" WHERE "+scoped+" AND "+approved;
const receiptPattern=/^[a-zA-Z0-9-]{16,80}$/;
const unavailable=()=>new ApiError(404,"The Discover photo is not available.");
export const discoveryPhotoEnabled=env=>env.DISCOVERY_PHOTO_ENABLED==="true"&&memberMediaEnabled(env)&&typeof env.DISCOVERY_IMAGE_SANITIZER?.fetch==="function";

async function readBounded(stream,max){
 if(!stream)throw new ApiError(400,"Choose a photo.");
 const reader=stream.getReader(),parts=[];
 let size=0;
 try{
  for(;;){
   const {done,value}=await reader.read();
   if(done)break;
   size+=value.byteLength;
   if(size>max){await reader.cancel();throw new ApiError(413,"Choose a photo up to 4 MB.");}
   parts.push(value);
  }
 }finally{reader.releaseLock();}
 return new Uint8Array(await new Blob(parts).arrayBuffer());
}

function cleanWebP(bytes){
 if(bytes.length<20)return false;
 const at=offset=>String.fromCharCode(...bytes.subarray(offset,offset+4));
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 if(at(0)!=="RIFF"||at(8)!=="WEBP"||view.getUint32(4,true)!==bytes.length-8)return false;
 let image=false,extended=false,alpha=false;
 for(let offset=12;offset<bytes.length;){
  if(offset+8>bytes.length||image)return false;
  const tag=at(offset),size=view.getUint32(offset+4,true),end=offset+8+size;
  if(!size||end+(size%2)>bytes.length)return false;
  if(size%2&&bytes[end]!==0)return false;
  if(tag==="VP8X"){
   // Allow only the alpha flag; in particular reject animation and data chunks.
   if(offset!==12||size!==10||(bytes[offset+8]&~0x10)!==0)return false;
   extended=true;
  }else if(tag==="ALPH"){
   if(!extended||alpha)return false;
   alpha=true;
  }else if(tag==="VP8 "||tag==="VP8L"){
   if(alpha&&tag!=="VP8 ")return false;
   image=true;
  }else return false; // EXIF, XMP, ICCP, ANIM, ANMF, or any unexpected payload.
  offset=end+size%2;
 }
 return image;
}

const ownQuery="SELECT p.id,p.storage_key,p.moderation_status AS status"+source+" WHERE c.member_id=? AND "+scoped;
export async function ownDiscoveryPhoto(env,memberId){
 const item=await env.DB.prepare(ownQuery).bind(memberId).first();
 return {photo:item?{status:item.status}:null};
}

export async function uploadDiscoveryPhoto(request,env,memberId){
 const type=request.headers.get("content-type")||"";
 if(!type.startsWith("multipart/form-data"))throw new ApiError(415,"Choose a photo to show in Discover.");
 if(Number(request.headers.get("content-length")||0)>limit+50000)throw new ApiError(413,"Choose a photo up to 4 MB.");
 const input=await readBounded(request.body,limit+50000);
 let form;
 try{form=await new Response(input,{headers:{"content-type":type}}).formData();}
 catch{throw new ApiError(400,"The photo could not be read.");}
 const file=form.get("file");
 if(!(file instanceof File)||!types.has(file.type)||file.size<1||file.size>limit||form.getAll("file").length!==1)
  throw new ApiError(400,"Choose one JPEG, PNG or WebP photo up to 4 MB.");
 if(form.getAll("consent").length!==1||form.get("consent")!=="show_in_discover")
  throw new ApiError(400,"Confirm that this photo can be shown to eligible members in Discover.");
 if((await ownDiscoveryPhoto(env,memberId)).photo)throw new ApiError(409,"Remove your current Discover photo before adding another.");
 // A private service binding must decode and resize to a single static WebP
 // without EXIF/XMP/ICC metadata, using bounded pixels/frames and never retaining the input.
 const normalized=await env.DISCOVERY_IMAGE_SANITIZER.fetch(new Request("https://images.internal/v1/discover-photo",{
  method:"POST",headers:{"content-type":file.type},body:file,signal:AbortSignal.timeout(8_000)
 })).catch(()=>{throw new ApiError(503,"Photo preparation is temporarily unavailable.");});
 if(normalized.status===422){await normalized.body?.cancel();throw new ApiError(422,"This image could not be prepared as a Discover photo.");}
 if(normalized.status!==200||normalized.headers.get("content-type")!==cleanMime){
  await normalized.body?.cancel();throw new ApiError(503,"Photo preparation is temporarily unavailable.");
 }
 const bytes=await readBounded(normalized.body,limit);
 if(!cleanWebP(bytes))
  throw new ApiError(503,"Photo preparation is temporarily unavailable.");
 // Scan exactly the sanitized bytes the reviewer and viewer can receive.
 const scan=await env.PROFILE_MEDIA_SCANNER.fetch(new Request("https://scanner.internal/v1/scan",{
  method:"POST",headers:{"content-type":cleanMime},body:bytes,signal:AbortSignal.timeout(8_000)
 })).catch(()=>{throw new ApiError(503,"Photo screening is temporarily unavailable.");});
 await scan.body?.cancel();
 if(scan.status===422)throw new ApiError(422,"This photo did not pass screening.");
 if(scan.status!==204)throw new ApiError(503,"Photo screening is temporarily unavailable.");
 const id=crypto.randomUUID(),key=memberId+"/discover/"+id;
 const object=await env.PROFILE_MEDIA.put(key,bytes,{httpMetadata:{contentType:cleanMime}});
 if(!object?.etag||object.etag.length>200||object.size!==bytes.length){
  await env.PROFILE_MEDIA.delete(key);
  throw new ApiError(503,"The photo could not be stored.");
 }
 try{
  await env.DB.batch([
   env.DB.prepare("INSERT INTO profile_media(id,member_id,media_type,audience,moderation_status,storage_key,mime_type,size_bytes) SELECT ?,id,'photo','hidden','pending',?,?,? FROM members WHERE id=? AND status='active' AND adult_assurance_status='passed' AND NOT EXISTS (SELECT 1"+source+" WHERE c.member_id=? AND "+scoped+")")
    .bind(id,key,cleanMime,bytes.length,memberId,memberId),
   env.DB.prepare("INSERT INTO staged_member_media_scans(media_id,storage_etag) VALUES (?,?)").bind(id,object.etag),
   env.DB.prepare("INSERT INTO staged_website_preview_choice(member_id,media_id) VALUES (?,?) ON CONFLICT(member_id) DO UPDATE SET media_id=excluded.media_id,opted_in_at=datetime('now')").bind(memberId,id)
  ]);
 }catch(error){
  await env.PROFILE_MEDIA.delete(key);
  if((await ownDiscoveryPhoto(env,memberId)).photo)throw new ApiError(409,"Remove your current Discover photo before adding another.");
  throw error;
 }
 return {photo:{status:"pending"}};
}

export async function withdrawDiscoveryPhoto(env,memberId){
 const item=await env.DB.prepare(ownQuery).bind(memberId).first();
 if(item){
  await env.DB.batch([
   env.DB.prepare("DELETE FROM staged_website_preview_choice WHERE member_id=? AND media_id=?").bind(memberId,item.id),
   env.DB.prepare("UPDATE profile_media SET withdrawn_at=datetime('now'),moderation_status='rejected' WHERE id=? AND member_id=? AND storage_key=member_id||'/discover/'||id AND withdrawn_at IS NULL").bind(item.id,memberId)
  ]);
  // Access revocation commits before storage deletion.
  if(env.PROFILE_MEDIA)await env.PROFILE_MEDIA.delete(item.storage_key);
 }
 return {photo:null};
}

export async function withDiscoveryPhotos(env,matches,receiptId){
 if(!discoveryPhotoEnabled(env)||!matches.length)return matches;
 const ids=matches.map(m=>m.id);
 try{
  const {results}=await env.DB.prepare(query+" AND c.member_id IN ("+ids.map(()=>"?").join(",")+")").bind(...ids).all();
  // The result only gives eligible viewers an opaque ID and the same-origin endpoint.
  const byOwner=new Map((results||[]).filter(r=>validMediaId(r.id)).map(r=>[r.member_id,r.id]));
  return matches.map(match=>byOwner.has(match.id)?{...match,photoUrl:"/api/discovery-photo?"+new URLSearchParams({receipt:receiptId,member:match.id,photo:byOwner.get(match.id)}).toString()}:match);
 }catch{return matches;} // Safe text-only matching while the staged schema is unavailable.
}

export async function readDiscoveryPhoto(env,viewer,{receiptId,memberId,id}){
 if(!receiptPattern.test(receiptId||"")||typeof memberId!=="string"||memberId.length>120||!validMediaId(id))throw unavailable();
 const network=agentNetworkEnabled(env);requireAgentNetwork(env);
 const receipt=await env.DB.prepare("SELECT intent_id,results_json FROM search_requests WHERE id=? AND member_id=? AND julianday(created_at)>=julianday('now','-30 minutes')").bind(receiptId,viewer).first();
 if(!receipt||!getIntent(receipt.intent_id)||!receiptMemberIds(receipt.results_json).includes(memberId)||(network&&!networkReceipt(receipt.results_json)))throw unavailable();
 const current=async()=>{
  const visible=await eligibleDiscovery(env.DB,{intent:receipt.intent_id,viewer,now:new Date().toISOString(),city:"",minAge:18,maxAge:99,
   freeAvailability:env.FREE_AVAILABILITY_ENABLED==="true",blocking:true,pool:discoveryReceiptPool(receipt.results_json),network,telegramRequired:introTelegramRequired(env)},[memberId]);
  return visible.length?env.DB.prepare(query+" AND c.member_id=? AND p.id=? AND EXISTS (SELECT 1 FROM members WHERE id=? AND status='active' AND adult_assurance_status='passed')").bind(memberId,id,viewer).first():null;
 };
 const row=await current();
 if(!row)throw unavailable();
 const object=await env.PROFILE_MEDIA.get(row.storage_key,{onlyIf:{etagMatches:row.storage_etag}});
 if(!object?.body||object.etag!==row.storage_etag||object.size!==row.size_bytes||object.httpMetadata?.contentType!==cleanMime){
  await object?.body?.cancel?.();throw unavailable();
 }
 const refreshed=await current();
 if(!refreshed||refreshed.storage_key!==row.storage_key||refreshed.storage_etag!==row.storage_etag){
  await object.body.cancel?.();throw unavailable();
 }
 return new Response(object.body,{headers:{"content-type":cleanMime,"content-length":String(row.size_bytes),
  "cache-control":"private, no-store, max-age=0","x-content-type-options":"nosniff","cross-origin-resource-policy":"same-origin",
  "content-security-policy":"default-src 'none'; frame-ancestors 'none'","referrer-policy":"no-referrer"}});
}
