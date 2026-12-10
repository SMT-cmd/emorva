import {ApiError} from "./auth.js";
import {getFounder} from "./founder-signin.js";
import {getTelegramFounder} from "./telegram-web-session.js";
import {expectedFounderId,founderPairingRequired} from "./telegram-founder-pairing.js";

const idOk=id=>typeof id==="string"&&/^[a-z0-9][a-z0-9_-]{0,79}$/i.test(id);
const MIME=new Map([["image/jpeg","photo"],["image/png","photo"],["image/webp","photo"],["video/mp4","video"],["video/webm","video"]]);
const maxBytes=20*1024*1024;
const dayPattern=/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
const rejectReasons=new Set(["policy_violation","identity_not_eligible","unavailable"]);
const select="SELECT p.id,p.member_id,p.media_type,p.created_at,p.storage_key,p.mime_type,p.size_bytes,p.moderation_status,m.status,m.adult_assurance_status FROM profile_media p JOIN members m ON m.id=p.member_id";
const eligible=r=>r.status==="active"&&r.adult_assurance_status==="passed";
const objectScoped=r=>r.storage_key===r.member_id+"/"+r.id&&MIME.get(r.mime_type)===r.media_type&&Number.isInteger(r.size_bytes)&&r.size_bytes>0&&r.size_bytes<=maxBytes;
function reviewerGuard(env,reviewer){
 if(env.FOUNDER_TELEGRAM_SIGNIN_ENABLED==="true"&&founderPairingRequired(env))return {
  sql:"EXISTS (SELECT 1 FROM staged_founder_roles f JOIN members r ON r.id=f.member_id JOIN staged_telegram_founder_pairings a ON a.redeemed_member_id=f.member_id WHERE f.member_id=? AND r.status IN ('active','pending') AND a.telegram_user_id=? AND a.redeemed_at IS NOT NULL AND a.revoked_at IS NULL)",
  args:[reviewer,expectedFounderId(env)]
 };
 return {sql:"EXISTS (SELECT 1 FROM staged_founder_roles f JOIN members r ON r.id=f.member_id WHERE f.member_id=? AND r.status='active')",args:[reviewer]};
}
export const mediaPlaybackEnabled=env=>env.MEDIA_MODERATION_PLAYBACK_ENABLED==="true"&&!!env.PROFILE_MEDIA;

export async function requireMediaReviewer(request,env){
 if(env.MEDIA_MODERATION_ENABLED!=="true"||!env.DB)throw new ApiError(404,"Media review is not available.");
 const site=request.headers.get("sec-fetch-site");
 if(site&&site!=="same-origin"&&site!=="none")throw new ApiError(403,"Open the reviewer workspace directly.");
 const founder=env.FOUNDER_TELEGRAM_SIGNIN_ENABLED==="true"?await getTelegramFounder(request,env):
  env.FOUNDER_SIGNIN_ENABLED==="true"?await getFounder(request,env):null;
 if(!founder?.memberId)throw new ApiError(401,"Sign in as the founder to review media.");
 return founder.memberId;
}

export async function mediaReviewQueue(env,reviewer,after){
 const [day="",id="",...extra]=(after||"|").split("|");
 if(extra.length||after&&(!dayPattern.test(day)||!idOk(id)))throw new ApiError(400,"Use the next page from the reviewer queue.");
 const {results}=await env.DB.prepare(select+" WHERE p.moderation_status='pending' AND p.member_id<>? AND (p.created_at>? OR (p.created_at=? AND p.id>?)) ORDER BY p.created_at,p.id LIMIT 26").bind(reviewer,day,day,id).all();
 const rows=results||[],items=rows.slice(0,25).map(r=>({id:r.id,type:r.media_type,createdAt:r.created_at,readyForReview:eligible(r)&&objectScoped(r),ownerEligible:eligible(r)}));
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
 return {r,head};
}

function singleRange(header,size){
 if(!header)return null;
 const parsed=/^bytes=(\d*)-(\d*)$/.exec(header);
 if(!parsed||(!parsed[1]&&!parsed[2])||parsed[1].length>9||parsed[2].length>9)return false;
 let start=parsed[1]?Number(parsed[1]):size-Math.min(Number(parsed[2]),size);
 const end=parsed[1]&&parsed[2]?Math.min(Number(parsed[2]),size-1):size-1;
 return start<0||start>=size||end<start?false:{offset:start,length:end-start+1};
}

export async function privateReviewPlayback(request,env,reviewer,id){
 const {r,head}=await pendingObject(env,reviewer,id),size=head.size;
 const headers={
  "cache-control":"private, no-store, max-age=0","content-type":r.mime_type,
  "x-content-type-options":"nosniff","cross-origin-resource-policy":"same-origin",
  "content-security-policy":"default-src 'none'; frame-ancestors 'none'","accept-ranges":"bytes","referrer-policy":"no-referrer"
 };
 const range=singleRange(request.headers.get("range"),size);
 if(range===false)return new Response(null,{status:416,headers:{...headers,"content-range":"bytes */"+size}});
 const object=await env.PROFILE_MEDIA.get(r.storage_key,{onlyIf:{etagMatches:head.etag},...(range?{range}:{})});
 if(!object?.body||object.etag!==head.etag)throw new ApiError(409,"The file changed. Open it again before reviewing.");
 const now=Math.floor(Date.now()/1000), reviewerCheck=reviewerGuard(env,reviewer);
 const result=await env.DB.batch([
  env.DB.prepare("DELETE FROM staged_media_review_proofs WHERE rowid IN (SELECT rowid FROM staged_media_review_proofs WHERE expires_at<=? LIMIT 32)").bind(now),
  env.DB.prepare("INSERT INTO staged_media_review_proofs(media_id,reviewer_id,reviewed_etag,expires_at) SELECT p.id,?,?,? FROM profile_media p JOIN members m ON m.id=p.member_id WHERE p.id=? AND p.moderation_status='pending' AND p.storage_key=? AND p.mime_type=? AND p.size_bytes=? AND m.status='active' AND m.adult_assurance_status='passed' AND "+reviewerCheck.sql+" ON CONFLICT(media_id,reviewer_id) DO UPDATE SET reviewed_etag=excluded.reviewed_etag,expires_at=excluded.expires_at").bind(reviewer,head.etag,now+900,id,r.storage_key,r.mime_type,r.size_bytes,...reviewerCheck.args)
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
 const now=Math.floor(Date.now()/1000);
 const gate=approving?" AND m.status='active' AND m.adult_assurance_status='passed' AND p.storage_key=? AND p.mime_type=? AND p.size_bytes=? AND EXISTS (SELECT 1 FROM staged_media_review_proofs WHERE media_id=p.id AND reviewer_id=? AND reviewed_etag=? AND expires_at>?)":"";
 const reviewerCheck=reviewerGuard(env,reviewer);
 const data=[reviewer,approving?"approved":"rejected",reason,object?.head.etag??null,id,reviewer,...reviewerCheck.args];
 if(object)data.push(object.r.storage_key,object.r.mime_type,object.r.size_bytes,reviewer,object.head.etag,now);
 const result=await env.DB.prepare("INSERT OR IGNORE INTO staged_media_moderation_audit(media_id,reviewer_id,status,reason,reviewed_etag) SELECT p.id,?,?,?,? FROM profile_media p JOIN members m ON m.id=p.member_id WHERE p.id=? AND p.member_id<>? AND p.moderation_status='pending' AND "+reviewerCheck.sql+gate).bind(...data).run();
 if(result.meta?.changes!==1)throw new ApiError(409,approving?"Open the current private preview before approving. The item may have already been reviewed.":"This item is no longer awaiting a decision.");
 return {status:approving?"approved":"rejected",published:false};
}
