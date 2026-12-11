const providerOrigin="https://verification.didit.me";
const hostedOrigin="https://verify.didit.me";
const internalOrigin="https://age-assurance.internal";
const applicableFeatures=new Set(["ID_VERIFICATION","LIVENESS","FACE_MATCH","IP_ANALYSIS"]);
const requiredFeatures=["ID_VERIFICATION","LIVENESS","FACE_MATCH"];
const unfinished=new Set(["NOT STARTED","IN PROGRESS","AWAITING USER","IN REVIEW","RESUBMITTED"]);
const denied=new Set(["DECLINED","EXPIRED","ABANDONED","KYC EXPIRED"]);
const uuid=value=>typeof value==="string"&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);
const status=value=>typeof value==="string"?value.trim().replaceAll("_"," ").toUpperCase():"";
const reply=(body,code=200)=>Response.json(body,{status:code,headers:{"cache-control":"private, no-store","referrer-policy":"no-referrer","x-content-type-options":"nosniff"}});
const unavailable=(code=503)=>reply({error:"Age verification is temporarily unavailable."},code);
const min=18,providerLifetime=3600;
const rollingSeconds=32*86400;
const liveSessionCap=20,sandboxCap=100;

async function jsonLimited(request,max){
 if(!request.body||Number(request.headers.get("content-length")||0)>max)throw Error("body");
 const reader=request.body.getReader(),decoder=new TextDecoder("utf-8",{fatal:true});
 let size=0,raw="";
 try{
  for(;;){
   const part=await reader.read();
   if(part.done)break;
   size+=part.value.byteLength;
   if(size>max){await reader.cancel();throw Error("body");}
   raw+=decoder.decode(part.value,{stream:true});
  }
  return JSON.parse(raw+decoder.decode());
 }finally{reader.releaseLock();}
}
function validSetup(env){
 const version=Number(env.DIDIT_WORKFLOW_VERSION);
 return env.DIDIT_AGE_ADAPTER_ENABLED==="true"&&!!env.DIDIT_AGE_DB&&
   ["sandbox","live"].includes(env.DIDIT_MODE)&&
   (env.DIDIT_MODE!=="live"||env.DIDIT_FREE_ONLY_CONFIRMED==="true")&&
   typeof env.DIDIT_API_KEY==="string"&&env.DIDIT_API_KEY.length>12&&/^[!-~]+$/.test(env.DIDIT_API_KEY)&&
   uuid(env.DIDIT_WORKFLOW_ID)&&Number.isSafeInteger(version)&&version>0;
}
function parseDate(s){
 if(typeof s!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(s))return null;
 const date=new Date(s+"T00:00:00.000Z");
 return Number.isNaN(date.valueOf())||date.toISOString().slice(0,10)!==s?null:date;
}
function adultOnDate(s,at){
 const dob=parseDate(s);
 if(!dob||dob.getUTCFullYear()<1900)return null;
 const current=new Date(at*1000),year=current.getUTCFullYear()-min,month=current.getUTCMonth(),day=current.getUTCDate();
 // A Feb 29 birthday is conservatively not treated as reached before March 1 in a non-leap year.
 const cutoff=new Date(Date.UTC(year,month,Math.min(day,new Date(Date.UTC(year,month+1,0)).getUTCDate())));
 return dob<=cutoff;
}
function checkedFields(value){
 if(!Array.isArray(value?.features)||value.features.some(f=>!applicableFeatures.has(f))||
   !requiredFeatures.every(f=>value.features.includes(f)))return false;
 const reportKeys=["id_verifications","liveness_checks","face_matches"];
 const [document]=Array.isArray(value.id_verifications)?value.id_verifications:[];
 return reportKeys.every(k=>Array.isArray(value[k])&&value[k].length===1&&status(value[k][0]?.status)==="APPROVED")&&
   document.verification_method==="document"&&document.assurance==="documentary"&&
   document.extracted_data==null&&value.status_override===null;
}
function approvedLink(value,id,env){
 if(!uuid(value?.session_id)||value.workflow_id!==env.DIDIT_WORKFLOW_ID||value.workflow_version!==Number(env.DIDIT_WORKFLOW_VERSION)||
   value.vendor_data!==id||typeof value.url!=="string")return null;
 try{
  const url=new URL(value.url);
  if(url.origin===hostedOrigin&&!url.username&&!url.password&&!url.search&&!url.hash&&/^\/session\/[A-Za-z0-9_-]{12}$/.test(url.pathname)&&
    url.pathname.endsWith("/"+value.session_token))return {sessionId:value.session_id,url:url.href};
 }catch{}
 return null;
}
async function callProvider(env,fetcher,path,options){
 const response=await fetcher(providerOrigin+path,{...options,redirect:"manual",signal:AbortSignal.timeout(6000),
  headers:{accept:"application/json","x-api-key":env.DIDIT_API_KEY,...options.headers}});
 if(!response.ok){await response.body?.cancel();return {error:response.status};}
 return {value:await jsonLimited(response,1024*1024)};
}
const lookup=(db,id)=>db.prepare("SELECT session_id,expires_at,workflow_id,workflow_version,mode FROM didit_age_sessions WHERE attempt_id=?").bind(id).first();
async function reserve(env,id,expiration,at){
 const db=env.DIDIT_AGE_DB,window=env.DIDIT_MODE==="live"?rollingSeconds:86400;
 await db.prepare("INSERT INTO didit_age_sessions(attempt_id,expires_at,created_at,workflow_id,workflow_version,mode) "+
  "SELECT ?,?,?,?,?,? WHERE (SELECT count(*) FROM didit_age_sessions WHERE mode=? AND created_at>?)<? ON CONFLICT(attempt_id) DO NOTHING")
  .bind(id,expiration,at,env.DIDIT_WORKFLOW_ID,Number(env.DIDIT_WORKFLOW_VERSION),env.DIDIT_MODE,env.DIDIT_MODE,at-window,env.DIDIT_MODE==="live"?liveSessionCap:sandboxCap).run();
 return lookup(db,id);
}
function matchesAttempt(row,expiration,env){
 return row?.expires_at===expiration&&row.workflow_id===env.DIDIT_WORKFLOW_ID&&row.workflow_version===Number(env.DIDIT_WORKFLOW_VERSION)&&row.mode===env.DIDIT_MODE;
}
const result=(attemptId,decision,adult)=>reply(adult===true?{attemptId,decision,ageAtLeast18:true}:{attemptId,decision});
async function begin(env,fetcher,id,expiration,at){
 if(expiration-at<30)return unavailable(410);
 const row=await reserve(env,id,expiration,at);
 if(!row)return unavailable(429);
 if(!matchesAttempt(row,expiration,env))return unavailable(409);
 const documentOnly={workflow_id:env.DIDIT_WORKFLOW_ID,vendor_data:id,session_expiration_time:providerLifetime};
 // A sandbox-only field causes a mistakenly supplied live credential to fail before creation.
 if(env.DIDIT_MODE==="sandbox")documentOnly.sandbox_scenario="approve";
 const provider=await callProvider(env,fetcher,"/v3/session/",{method:"POST",
   headers:{"content-type":"application/json","Idempotency-Key":"emorva-adult-v1-"+id},body:JSON.stringify(documentOnly)});
 if(provider.error)return unavailable(provider.error===402||provider.error===429?429:503);
 const link=approvedLink(provider.value,id,env);
 if(!link||row.session_id&&row.session_id!==link.sessionId)return unavailable();
 await env.DIDIT_AGE_DB.prepare("UPDATE didit_age_sessions SET session_id=? WHERE attempt_id=? AND session_id IS NULL").bind(link.sessionId,id).run();
 const stored=await lookup(env.DIDIT_AGE_DB,id);
 if(stored?.session_id!==link.sessionId)return unavailable();
 return reply({attemptId:id,url:link.url});
}
async function check(env,fetcher,id,expiration,at){
 const row=await lookup(env.DIDIT_AGE_DB,id);
 if(!matchesAttempt(row,expiration,env))return unavailable(404);
 if(!row.session_id)return result(id,"pending");
 const provider=await callProvider(env,fetcher,"/v3/session/"+row.session_id+"/decision/",{method:"GET",headers:{}});
 if(provider.error)return unavailable(provider.error===429?429:503);
 const v=provider.value,st=status(v?.status);
 if(v?.session_kind!=="user"||v.session_id!==row.session_id||v.workflow_id!==row.workflow_id||v.vendor_data!==id||
    v.environment!==env.DIDIT_MODE)return unavailable();
 if(unfinished.has(st))return result(id,"pending");
 if(denied.has(st))return result(id,"failed");
 if(st!=="APPROVED")return unavailable();
 // Sandbox can exercise hosted paths but never produces usable Emorva adult proof.
 if(v.environment!=="live")return result(id,"pending");
 if(!checkedFields(v))return result(id,"failed");
 const adult=adultOnDate(v.id_verifications[0].date_of_birth,at);
 return adult===true?result(id,"passed",true):result(id,"failed");
}
export async function handle(request,env,fetcher=fetch,at=Math.floor(Date.now()/1000)){
 try{
  const url=new URL(request.url);
  if(url.origin!==internalOrigin||url.search||url.hash||!["/begin","/check"].includes(url.pathname)||request.method!=="POST")return unavailable(404);
  if(!validSetup(env))return unavailable();
  if(request.headers.get("content-type")?.split(";")[0]!=="application/json")return unavailable(415);
  let d;try{d=await jsonLimited(request,1024);}catch{return unavailable(400);}
  if(!d||Object.keys(d).sort().join()!=="attemptId,expiresAt,minimumAge"||!uuid(d.attemptId)||d.minimumAge!==min||
   !Number.isSafeInteger(d.expiresAt)||d.expiresAt<=at||d.expiresAt>at+1800)return unavailable(400);
  return await (url.pathname==="/begin"?begin:check)(env,fetcher,d.attemptId,d.expiresAt,at);
 }catch{return unavailable();}
}
export default {
 fetch(request,env){return handle(request,env);},
 scheduled(_controller,env,ctx){
  if(env.DIDIT_AGE_DB)ctx.waitUntil(env.DIDIT_AGE_DB.prepare("DELETE FROM didit_age_sessions WHERE created_at<=unixepoch()-?").bind(rollingSeconds).run());
 },
};
