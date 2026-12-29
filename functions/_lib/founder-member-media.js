import {ApiError,boundedBody} from "./auth.js";
import {singleMediaRange,validMediaId,acceptedMedia} from "./member-media.js";
import {telegramAlbumEnabled} from "./telegram-album.js";

const missing=()=>new ApiError(404,"This profile media is no longer available.");
const validSource=s=>s==="website"||s==="telegram";
const reasons=new Set(["policy_violation","wrong_person","other"]);
const flags=new Set([...reasons,"clear"]);
const headers={
 "cache-control":"private, no-store, max-age=0","x-content-type-options":"nosniff",
 "cross-origin-resource-policy":"same-origin","content-security-policy":"default-src 'none'; frame-ancestors 'none'",
 "referrer-policy":"no-referrer","x-robots-tag":"noindex, nofollow","accept-ranges":"bytes"
};
const maxPhoto=8*1024*1024,maxVideo=20*1024*1024,maxWebsite=15*1024*1024;
const eligible="m.status IN ('active','pending') AND m.adult_assurance_status<>'failed'";
const order="(source='telegram') DESC,sequence ASC,createdAt ASC,id ASC";
const flagKey=r=>"founder-media:"+r.source+":"+r.memberId+":"+r.id;

export function requireFounderMediaOrigin(request){
 const site=request.headers.get("sec-fetch-site");
 if(site&&site!=="same-origin"&&site!=="none")throw new ApiError(403,"Open the founder workspace directly.");
}

// Media from the two ordinary upload paths only. In particular, this never
// reads manual age-review files, the Crown database, contact details or
// credentials. Telegram items stay tied to the currently linked account;
// website bytes must have a matching scan receipt and member-owned key.
function sourceSql(env){
 const parts=[];
 if(env.PROFILE_MEDIA&&env.MEDIA_MODERATION_ENABLED==="true"&&env.MEDIA_MODERATION_PLAYBACK_ENABLED==="true")parts.push(
  "SELECT p.id,p.member_id AS memberId,p.media_type AS type,'website' AS source,0 AS sequence,p.created_at AS createdAt,"+
  "p.storage_key AS storageKey,p.mime_type AS mimeType,p.size_bytes AS sizeBytes,s.storage_etag AS storageEtag,"+
  "p.moderation_status AS moderation,NULL AS fileRef,NULL AS uniqueRef "+
  "FROM profile_media p JOIN members m ON m.id=p.member_id JOIN staged_member_media_scans s ON s.media_id=p.id "+
  "WHERE "+eligible+" AND p.withdrawn_at IS NULL AND p.telegram_file_id IS NULL AND p.audience='hidden' "+
  "AND p.moderation_status IN ('pending','approved') AND p.size_bytes BETWEEN 1 AND "+maxWebsite+
  " AND length(s.storage_etag)>0 AND ((p.storage_key=p.member_id||'/'||p.id AND "+
  "((p.media_type='photo' AND p.mime_type IN ('image/jpeg','image/png','image/webp')) OR "+
  "(p.media_type='video' AND p.mime_type IN ('video/mp4','video/webm')))) OR "+
  "(p.storage_key=p.member_id||'/discover/'||p.id AND p.media_type='photo' AND p.mime_type='image/webp' "+
  "AND EXISTS (SELECT 1 FROM staged_website_preview_choice c WHERE c.member_id=p.member_id AND c.media_id=p.id)))"
 );
 if(telegramAlbumEnabled(env))parts.push(
  "SELECT f.id,f.member_id AS memberId,f.media_type AS type,'telegram' AS source,f.telegram_message_id AS sequence,NULL AS createdAt,"+
  "NULL AS storageKey,NULL AS mimeType,NULL AS sizeBytes,NULL AS storageEtag,NULL AS moderation,f.file_id AS fileRef,f.file_unique_id AS uniqueRef "+
  "FROM telegram_profile_album_files f JOIN members m ON m.id=f.member_id AND m.telegram_user_id=f.telegram_user_id "+
  "WHERE "+eligible+" AND f.media_type IN ('photo','video') AND length(f.file_id) BETWEEN 1 AND 512 AND length(f.file_unique_id) BETWEEN 1 AND 256"
 );
 return parts.length?"WITH media AS ("+parts.join(" UNION ALL ")+") ":null;
}
const ref=r=>({source:r.source,id:r.id});
const validRef=r=>validSource(r?.source)&&validMediaId(r.id);

export async function founderMediaSummaries(env,founder,ids){
 const summaries=new Map();
 if(!ids.length)return summaries;
 const sql=sourceSql(env);
 if(!sql)return summaries;
 const rows=await env.DB.prepare(sql+
  "SELECT memberId,id,source,type,n FROM (SELECT memberId,id,source,type,"+
  "COUNT(*) OVER (PARTITION BY memberId) AS n,ROW_NUMBER() OVER (PARTITION BY memberId,type ORDER BY "+order+") AS rank "+
  "FROM media WHERE memberId<>? AND memberId IN ("+ids.map(()=>"?").join(",")+")) WHERE rank=1"
 ).bind(founder,...ids).all();
 for(const r of rows.results||[]){
  if(!validRef(r))continue;
  const summary=summaries.get(r.memberId)||{count:r.n,anchor:null,photo:null};
  if(r.type==="photo")summary.photo=ref(r);
  if(!summary.anchor||r.type==="photo")summary.anchor=ref(r);
  summaries.set(r.memberId,summary);
 }
 return summaries;
}

async function getMedia(env,founder,source,id,memberId){
 if(!validSource(source)||!validMediaId(id))throw new ApiError(400,"Choose a profile media item.");
 const sql=sourceSql(env);
 if(!sql)throw missing();
 // Never accept member identity from a client. The anchor is resolved to
 // its existing owner; subsequent item requests are constrained to that owner.
 const row=await env.DB.prepare(sql+"SELECT * FROM media WHERE source=? AND id=? AND memberId<>?"+(memberId?" AND memberId=?":""))
  .bind(source,id,founder,...(memberId?[memberId]:[])).first();
 if(!row)throw missing();
 return row;
}
const currentFlagSql="COALESCE((SELECT substr(a.action,12) FROM admin_audit a WHERE a.subject='founder-media:'||media.source||':'||media.memberId||':'||media.id "+
 "AND a.action IN ('media:flag:policy_violation','media:flag:wrong_person','media:flag:other','media:flag:clear') ORDER BY a.rowid DESC LIMIT 1),'clear')";
export async function founderMediaList(env,founder,anchorSource,anchorId,page){
 if(!/^\d{1,6}$/.test(page??"0"))throw new ApiError(400,"Choose a valid media page.");
 const anchor=await getMedia(env,founder,anchorSource,anchorId);
 const sql=sourceSql(env);
 const totalRow=await env.DB.prepare(sql+"SELECT COUNT(*) AS count FROM media WHERE memberId=?").bind(anchor.memberId).first();
 const total=Number(totalRow?.count??0);
 const current=Math.min(Number(page??0),Math.max(0,Math.ceil(total/20)-1));
 const {results}=await env.DB.prepare(sql+"SELECT id,source,type,moderation,"+currentFlagSql+" AS flag FROM media "+
  "WHERE memberId=? ORDER BY "+order+" LIMIT 20 OFFSET ?").bind(anchor.memberId,current*20).all();
 return {total,page:current,items:(results||[]).filter(validRef).map(r=>({id:r.id,source:r.source,type:r.type,moderation:r.moderation,flag:reasons.has(r.flag)?r.flag:null}))};
}

function fileHeaders(mime,size,range){
 return {...headers,"content-type":mime,"content-length":String(range?.length??size),
  ...(range?{"content-range":"bytes "+range.offset+"-"+(range.offset+range.length-1)+"/"+size}:{})};
}
function unsatisfiable(size){return new Response(null,{status:416,headers:{...headers,"content-range":"bytes */"+size}});}
function sameFile(a,b){
 return a.id===b.id&&a.source===b.source&&a.memberId===b.memberId&&a.type===b.type&&
  a.storageKey===b.storageKey&&a.storageEtag===b.storageEtag&&a.mimeType===b.mimeType&&a.sizeBytes===b.sizeBytes&&
  a.fileRef===b.fileRef&&a.uniqueRef===b.uniqueRef;
}
async function websiteFile(request,env,row,refresh){
 const size=row.sizeBytes;
 if(acceptedMedia.get(row.mimeType)!==row.type||!Number.isSafeInteger(size)||size<1||size>maxWebsite)throw missing();
 const range=singleMediaRange(request.headers.get("range"),size);
 if(range===false)return unsatisfiable(size);
 const asset=await env.PROFILE_MEDIA.get(row.storageKey,{onlyIf:{etagMatches:row.storageEtag},...(range?{range}:{})});
 if(!asset?.body||asset.etag!==row.storageEtag||asset.size!==size||asset.httpMetadata?.contentType!==row.mimeType){
  await asset?.body?.cancel?.();throw missing();
 }
 try{await refresh();}catch(e){await asset.body.cancel?.();throw e;}
 return new Response(asset.body,{status:range?206:200,headers:fileHeaders(row.mimeType,size,range)});
}
const mediaExtension={jpg:"image/jpeg",jpeg:"image/jpeg",png:"image/png",webp:"image/webp",mp4:"video/mp4",webm:"video/webm"};
function matchesFormat(mime,b){
 const at=(offset,text)=>String.fromCharCode(...b.subarray(offset,offset+text.length))===text;
 const prefix=(offset,bytes)=>bytes.every((n,i)=>b[offset+i]===n);
 switch(mime){
  case "image/jpeg":return prefix(0,[255,216,255]);
  case "image/png":return prefix(0,[137,80,78,71,13,10,26,10]);
  case "image/webp":return at(0,"RIFF")&&at(8,"WEBP");
  case "video/mp4":return b.length>=12&&at(4,"ftyp");
  case "video/webm":return prefix(0,[26,69,223,163]);
 }
 return false;
}
async function telegramFile(request,env,row,refresh){
 const max=row.type==="photo"?maxPhoto:maxVideo;
 // Do not accept any URL/path/ref from the browser and never redirect it to
 // Telegram. A stored upload ref is looked up with the existing bot only.
 let result;
 try{
  const info=await fetch("https://api.telegram.org/bot"+env.TELEGRAM_BOT_TOKEN+"/getFile",{
   method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({file_id:row.fileRef}),
   redirect:"error",signal:AbortSignal.timeout(8000)
  });
  if(!info.ok){await info.body?.cancel();throw missing();}
  const data=JSON.parse(new TextDecoder().decode(await boundedBody(info,16000)));
  if(data?.ok!==true)throw missing();
  result=data.result;
 }catch{throw missing();}
 let size=result?.file_size;
 const path=result?.file_path;
 const part=typeof path==="string"?/^(?:photos|videos|documents|profile_photos)\/[A-Za-z0-9_-]{1,100}\.(jpe?g|png|webp|mp4|webm)$/i.exec(path):null;
 if(!part||result.file_unique_id!==row.uniqueRef||size!=null&&(!Number.isSafeInteger(size)||size<1||size>max))throw missing();
 const mime=mediaExtension[part[1].toLowerCase()];
 if(acceptedMedia.get(mime)!==row.type)throw missing();
 let range=size==null?null:singleMediaRange(request.headers.get("range"),size);
 if(range===false)return unsatisfiable(size);
 // A cleared/unlinked album, deleted account or revoked Founder session can
 // invalidate a getFile result. Re-check before any remote file retrieval.
 const download=async wanted=>{
  await refresh();
  let response;
  try{
   const rangeHeader=wanted?"bytes="+wanted.offset+"-"+(wanted.offset+wanted.length-1):null;
   response=await fetch("https://api.telegram.org/file/bot"+env.TELEGRAM_BOT_TOKEN+"/"+path,{
    redirect:"error",signal:AbortSignal.timeout(12000),...(rangeHeader?{headers:{range:rangeHeader}}:{})
   });
   const contentType=(response.headers.get("content-type")||"").split(";")[0].trim().toLowerCase();
   if(contentType&&contentType!==mime&&contentType!=="application/octet-stream")throw missing();
   if(response.status===206){
    if(!wanted||response.headers.get("content-range")!=="bytes "+wanted.offset+"-"+(wanted.offset+wanted.length-1)+"/"+size)throw missing();
    const bytes=await boundedBody(response,wanted.length);
    if(bytes.byteLength!==wanted.length)throw missing();
    return {bytes,partial:true};
   }
   // Some Telegram file servers ignore Range. Accept a bounded complete file
   // and slice locally in that case, never an unbounded or mismatched body.
   if(response.status!==200)throw missing();
   const bytes=await boundedBody(response,max);
   if(!bytes.byteLength||size!=null&&bytes.byteLength!==size||!matchesFormat(mime,bytes))throw missing();
   return {bytes,partial:false};
  }catch{try{await response?.body?.cancel();}catch{}throw missing();}
 };
 const downloaded=await download(range);
 let bytes=downloaded.bytes;
 if(downloaded.partial){
  // Validate file signature even for a nonzero byte range. Only a tiny
  // bounded prefix is needed when the upstream CDN supports ranges.
  const signatureLength=Math.min(16,size);
  if(range.offset!==0||bytes.length<signatureLength){
   const prefix=await download({offset:0,length:signatureLength});
   if(!matchesFormat(mime,prefix.bytes))throw missing();
  }else if(!matchesFormat(mime,bytes))throw missing();
 }else{
  size=bytes.byteLength;
  range=singleMediaRange(request.headers.get("range"),size);
  if(range===false)return unsatisfiable(size);
  if(range)bytes=bytes.subarray(range.offset,range.offset+range.length);
 }
 await refresh();
 return new Response(bytes,{status:range?206:200,headers:fileHeaders(mime,size,range)});
}

export async function founderMediaPlayback(request,env,founder,{anchorSource,anchorId,source,id},reauthorize){
 const anchor=await getMedia(env,founder,anchorSource,anchorId);
 const row=await getMedia(env,founder,source,id,anchor.memberId);
 const refresh=async()=>{
  if(await reauthorize()!==founder)throw missing();
  const currentAnchor=await getMedia(env,founder,anchorSource,anchorId,anchor.memberId);
  const current=await getMedia(env,founder,source,id,anchor.memberId);
  if(!sameFile(anchor,currentAnchor)||!sameFile(row,current))throw missing();
 };
 return source==="website"?websiteFile(request,env,row,refresh):telegramFile(request,env,row,refresh);
}

export async function setFounderMediaFlag(env,founder,{anchorSource,anchorId,source,id,reason}){
 if(!flags.has(reason))throw new ApiError(400,"Choose a flag reason or clear the existing flag.");
 const anchor=await getMedia(env,founder,anchorSource,anchorId);
 const row=await getMedia(env,founder,source,id,anchor.memberId);
 const subject=flagKey(row),action="media:flag:"+reason;
 // Keep the existing moderation/review and member privacy state intact: this
 // is a reversible Founder follow-up mark only. Append existing audit records;
 // check role and the exact item again inside the write, not only in JS.
 const result=await env.DB.prepare(sourceSql(env)+
  "INSERT INTO admin_audit(id,actor,action,subject) SELECT ?,?,?,? "+
  "WHERE EXISTS(SELECT 1 FROM staged_founder_roles WHERE member_id=?) "+
  "AND EXISTS(SELECT 1 FROM media WHERE source=? AND id=? AND memberId=?) "+
  "AND EXISTS(SELECT 1 FROM media WHERE source=? AND id=? AND memberId=?) "+
  "AND COALESCE((SELECT action FROM admin_audit WHERE subject=? AND action IN ('media:flag:policy_violation','media:flag:wrong_person','media:flag:other','media:flag:clear') ORDER BY rowid DESC LIMIT 1),'media:flag:clear')<>?"
 ).bind(crypto.randomUUID(),founder,action,subject,founder,source,id,row.memberId,anchorSource,anchorId,row.memberId,subject,action).run();
 if(result.meta?.changes!==1){
  const role=await env.DB.prepare("SELECT 1 AS found FROM staged_founder_roles WHERE member_id=?").bind(founder).first();
  await getMedia(env,founder,anchorSource,anchorId,row.memberId);
  await getMedia(env,founder,source,id,row.memberId);
  if(!role)throw missing();
  const prior=await env.DB.prepare("SELECT action FROM admin_audit WHERE subject=? AND action IN ('media:flag:policy_violation','media:flag:wrong_person','media:flag:other','media:flag:clear') ORDER BY rowid DESC LIMIT 1").bind(subject).first();
  if((prior?.action||"media:flag:clear")!==action)throw new ApiError(409,"The review changed. Open this media again.");
 }
 return {flag:reason==="clear"?null:reason};
}

export async function directoryPortrait(request,env,founder,ref,kind,reauthorize){
 if(!/^[a-f0-9]{32}$/.test(ref)||!["profile","telegram"].includes(kind))throw missing();
 const lookup=()=>env.DB.prepare(`SELECT m.telegram_user_id AS tg,d.consent_ms AS consent
 FROM member_directory_portraits d JOIN members m ON m.id=d.member_id
 WHERE d.ref=? AND m.id<>? AND m.status IN ('pending','active') AND m.adult_assurance_status<>'failed'`).bind(ref,founder).first();
 const row=await lookup();
 if(!row)throw missing();
 const refresh=async()=>{
  if(await reauthorize()!==founder)throw missing();
  const fresh=await lookup();
  if(!fresh||fresh.tg!==row.tg||fresh.consent!==row.consent)throw missing();
 };
 if(kind==="profile"){
  if(!row.consent)throw missing();
  const photo=await env.DB.prepare("SELECT jpeg FROM member_directory_portraits WHERE ref=? AND consent_ms=?").bind(ref,row.consent).first();
  const bytes=new Uint8Array(photo?.jpeg||[]);
  if(!matchesFormat("image/jpeg",bytes))throw missing();
  await refresh();
  return new Response(bytes,{headers:fileHeaders("image/jpeg",bytes.length)});
 }
 if(!telegramAlbumEnabled(env)||!row.tg||!Number.isSafeInteger(Number(row.tg)))throw missing();
 let photo;
 try{
  const res=await fetch("https://api.telegram.org/bot"+env.TELEGRAM_BOT_TOKEN+"/getUserProfilePhotos",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({user_id:Number(row.tg),limit:1}),redirect:"error",signal:AbortSignal.timeout(6000)});
  const result=JSON.parse(new TextDecoder().decode(await boundedBody(res,32000)));
  if(res.ok&&result.ok)photo=result.result?.photos?.[0]?.[0];
 }catch{throw missing()}
 if(!photo?.file_id||!photo.file_unique_id)throw missing();
 return telegramFile(request,env,{fileRef:photo.file_id,uniqueRef:photo.file_unique_id,type:"photo"},refresh);
}
