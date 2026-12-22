import {ApiError} from "./auth.js";
import {requireOperator} from "./operations-access.js";
import {singleMediaRange} from "./member-media.js";

const idOk=id=>typeof id==="string"&&/^[a-z0-9][a-z0-9_-]{0,79}$/i.test(id);
const MIME=new Map([["image/jpeg","photo"],["image/png","photo"],["image/webp","photo"],["video/mp4","video"],["video/webm","video"]]);
const maxBytes=20*1024*1024;
const dayPattern=/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
const rejectReasons=new Set(["policy_violation","identity_not_eligible","unavailable"]);
const select="SELECT p.id,p.member_id,p.media_type,p.created_at,p.storage_key,p.mime_type,p.size_bytes,p.moderation_status,m.status,m.adult_assurance_status FROM profile_media p JOIN members m ON m.id=p.member_id";
const eligible=r=>r.status==="active"&&r.adult_assurance_status==="passed";
const discoveryItem=r=>r.media_type==="photo"&&r.mime_type==="image/webp"&&r.storage_key===r.member_id+"/discover/"+r.id;
const objectScoped=r=>(r.storage_key===r.member_id+"/"+r.id||discoveryItem(r))&&MIME.get(r.mime_type)===r.media_type&&Number.isInteger(r.size_bytes)&&r.size_bytes>0&&r.size_bytes<=maxBytes;
// Re-check the active grant in SQL immediately before exposing a queue or
// recording a playback proof/decision; a role revoked mid-request cannot act.
const reviewerGrant="EXISTS (SELECT 1 FROM staged_operations_roles o JOIN members r ON r.id=o.member_id WHERE o.member_id=? AND o.role='trust_safety' AND o.revoked_at IS NULL AND r.status='active')";
export const mediaPlaybackEnabled=env=>env.MEDIA_MODERATION_PLAYBACK_ENABLED==="true"&&!!env.PROFILE_MEDIA;
const scanProofRequired=env=>env.MEMBER_MEDIA_ENABLED==="true";
const scanReadySql=env=>scanProofRequired(env)?" AND EXISTS (SELECT 1 FROM staged_member_media_scans s WHERE s.media_id=p.id)":"";

export async function requireMediaReviewer(request,env){
 if(env.MEDIA_MODERATION_ENABLED!=="true"||!env.DB)throw new ApiError(404,"Media review is not available.");
 const site=request.headers.get("sec-fetch-site");
 if(site&&site!=="same-origin"&&site!=="none")throw new ApiError(403,"Open the reviewer workspace directly.");
 const {memberId}=await requireOperator(request,env,"trust_safety");
 return memberId;
}

export async function mediaReviewQueue(env,reviewer,after){
 const [day="",id="",...extra]=(after||"|").split("|");
 if(extra.length||after&&(!dayPattern.test(day)||!idOk(id)))throw new ApiError(400,"Use the next page from the reviewer queue.");
 const {results}=await env.DB.prepare((scanProofRequired(env)?select.replace(" FROM profile_media",",(SELECT s.storage_etag FROM staged_member_media_scans s WHERE s.media_id=p.id) AS scan_etag FROM profile_media"):select)+" WHERE p.moderation_status='pending' AND p.member_id<>? AND (p.created_at>? OR (p.created_at=? AND p.id>?)) AND "+reviewerGrant+" ORDER BY p.created_at,p.id LIMIT 26").bind(reviewer,day,day,id,reviewer).all();
 const rows=results||[],items=rows.slice(0,25).map(r=>({id:r.id,type:r.media_type,createdAt:r.created_at,readyForReview:eligible(r)&&objectScoped(r)&&(!scanProofRequired(env)||!!r.scan_etag),ownerEligible:eligible(r),...(discoveryItem(r)?{scope:"discover"}:{})}));
 const last=items.at(-1);
 return {items,playbackEnabled:mediaPlaybackEnabled(env),nextCursor:rows.length>25?last.createdAt+"|"+last.id:null};
}

async function pendingObject(env,reviewer,id){
 if(!idOk(id))throw new ApiError(400,"Choose a media item.");
 if(!mediaPlaybackEnabled(env))throw new ApiError(503,"Private review playback is not active.");
 const r=await env.DB.prepare(select+" WHERE p.id=? AND p.member_id<>? AND p.moderation_status='pending'").bind(id,reviewer).first();
 if(!r||!eligible(r)||!objectScoped(r))throw new ApiError(404,"This item is not available for review.");
 const head=await env.PROFILE_MEDIA.head(r.storage_key);
 if(!head||head.size!==r.size_bytes||head.httpMetadata?.contentType!==r.mime_type||!head.etag)throw new ApiError(404,"This item is not available for review.");
 if(scanProofRequired(env)){
  const scan=await env.DB.prepare("SELECT storage_etag FROM staged_member_media_scans WHERE media_id=?").bind(id).first();
  if(scan?.storage_etag!==head.etag)throw new ApiError(404,"This item has not cleared private screening.");
 }
 return {r,head};
}


export async function privateReviewPlayback(request,env,reviewer,id){
 const {r,head}=await pendingObject(env,reviewer,id),size=head.size;
 const headers={
  "cache-control":"private, no-store, max-age=0","content-type":r.mime_type,
  "x-content-type-options":"nosniff","cross-origin-resource-policy":"same-origin",
  "content-security-policy":"default-src 'none'; frame-ancestors 'none'","accept-ranges":"bytes","referrer-policy":"no-referrer"
 };
 const range=singleMediaRange(request.headers.get("range"),size);
 if(range===false)return new Response(null,{status:416,headers:{...headers,"content-range":"bytes */"+size}});
 const object=await env.PROFILE_MEDIA.get(r.storage_key,{onlyIf:{etagMatches:head.etag},...(range?{range}:{})});
 if(!object?.body||object.etag!==head.etag)throw new ApiError(409,"The file changed. Open it again before reviewing.");
 const now=Math.floor(Date.now()/1000);
 const result=await env.DB.batch([
  env.DB.prepare("DELETE FROM staged_media_review_proofs WHERE rowid IN (SELECT rowid FROM staged_media_review_proofs WHERE expires_at<=? LIMIT 32)").bind(now),
  env.DB.prepare("INSERT INTO staged_media_review_proofs(media_id,reviewer_id,reviewed_etag,expires_at) SELECT p.id,?,?,? FROM profile_media p JOIN members m ON m.id=p.member_id WHERE p.id=? AND p.moderation_status='pending' AND p.storage_key=? AND p.mime_type=? AND p.size_bytes=? AND m.status='active' AND m.adult_assurance_status='passed' AND "+reviewerGrant+scanReadySql(env)+" ON CONFLICT(media_id,reviewer_id) DO UPDATE SET reviewed_etag=excluded.reviewed_etag,expires_at=excluded.expires_at").bind(reviewer,head.etag,now+900,id,r.storage_key,r.mime_type,r.size_bytes,reviewer)
 ]);
 if(result[1]?.meta?.changes!==1)throw new ApiError(409,"This item is no longer awaiting review.");
 headers["content-length"]=String(range?.length??size);
 if(range)headers["content-range"]="bytes "+range.offset+"-"+(range.offset+range.length-1)+"/"+size;
 return new Response(object.body,{status:range?206:200,headers});
}

export async function decideMedia(env,reviewer,input){
 const {id,decision}=input;
 if(!idOk(id)||!["approve","reject"].includes(decision))throw new ApiError(400,"Choose a media item and decision.");
 const approving=decision==="approve",reason=approving?"policy_passed":input.reason;
 if(approving&&input.reviewed!==true)throw new ApiError(400,"Confirm that you reviewed this file.");
 if(!approving&&!rejectReasons.has(reason))throw new ApiError(400,"Choose a rejection reason.");
 const object=approving?await pendingObject(env,reviewer,id):null;
 if(object&&discoveryItem(object.r)&&input.discover!==true)throw new ApiError(400,"Confirm the photo meets the Discover rules.");
 const now=Math.floor(Date.now()/1000);
 const gate=approving?" AND m.status='active' AND m.adult_assurance_status='passed' AND p.storage_key=? AND p.mime_type=? AND p.size_bytes=? AND EXISTS (SELECT 1 FROM staged_media_review_proofs WHERE media_id=p.id AND reviewer_id=? AND reviewed_etag=? AND expires_at>?)":"";
 const data=[reviewer,approving?"approved":"rejected",reason,object?.head.etag??null,id,reviewer,reviewer];
 if(object)data.push(object.r.storage_key,object.r.mime_type,object.r.size_bytes,reviewer,object.head.etag,now);
 const result=await env.DB.prepare("INSERT OR IGNORE INTO staged_media_moderation_audit(media_id,reviewer_id,status,reason,reviewed_etag) SELECT p.id,?,?,?,? FROM profile_media p JOIN members m ON m.id=p.member_id WHERE p.id=? AND p.member_id<>? AND p.moderation_status='pending' AND "+reviewerGrant+gate+(approving?scanReadySql(env):"")).bind(...data).run();
 if(result.meta?.changes!==1)throw new ApiError(409,approving?"Open the current private preview before approving. The item may have already been reviewed.":"This item is no longer awaiting a decision.");
 return {status:approving?"approved":"rejected",published:false};
}
