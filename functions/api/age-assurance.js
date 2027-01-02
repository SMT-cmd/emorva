import {eligible,assigned} from "../_lib/review-tasks.js";
import {dispatch} from "../_lib/age-alerts.js";
import {ApiError,bodyJson,responseError,authenticate} from "../_lib/auth.js";
import {sameOrigin,telegramMember} from "../_lib/telegram-web-session.js";
import {getWebsiteMember} from "../_lib/website-member.js";
import {founderAccess} from "../_lib/founder-access.js";
import {ageFlowEnabled} from "../_lib/age-environment.js";

const headers={"cache-control":"private, no-store","vary":"Cookie, Authorization","referrer-policy":"no-referrer","x-content-type-options":"nosniff","cross-origin-resource-policy":"same-origin"};
const reply=data=>Response.json(data,{headers});
const key=id=>"age-evidence/"+id;
const sql=(env,q,...args)=>env.DB.prepare(q).bind(...args);
const cutoff=()=>Date.now()-604800000;
const active="m.status IN ('active','pending') AND m.adult_assurance_status<>'passed'";
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const pageSize=50;
function page(value){return /^\d{1,5}$/.test(value||"")?Number(value):0}
// Founder-only metadata. Closed submissions never expose their deleted photos.
// Missing or changed profile data must not hide a valid pending review.
async function queue(env,actor,params){
 const expires=cutoff(),pageIndex=page(params.get("page")),historyPage=page(params.get("historyPage")),selectedId=params.get("review");
 const rows=`WITH reviews AS (
 SELECT r.id,r.age,r.submitted,r.decided,coalesce(nullif(p.public_name,''),'Member') name,p.age_years currentAge,
 CASE WHEN r.state='pending' AND r.submitted<=? THEN 'expired'
 WHEN r.state='pending' AND (m.id=? OR NOT (${active})) THEN 'unavailable'
 ELSE r.state END state
 FROM manual_age_reviews r JOIN members m ON m.id=r.member_id LEFT JOIN member_profiles p ON p.member_id=m.id
 )`;
 const query=(s,...args)=>sql(env,rows+s,expires,actor,...args);
 const [pending,history,counts,selected]=await Promise.all([
 query("SELECT * FROM reviews WHERE state='pending' ORDER BY submitted,id LIMIT ? OFFSET ?",pageSize,pageIndex*pageSize).all(),
 query("SELECT * FROM reviews WHERE state<>'pending' ORDER BY coalesce(decided,submitted) DESC,id DESC LIMIT ? OFFSET ?",pageSize,historyPage*pageSize).all(),
 query("SELECT count(*) total,coalesce(sum(state='pending'),0) pending FROM reviews").first(),
 selectedId&&uuid.test(selectedId)?query("SELECT * FROM reviews WHERE id=?",selectedId).first():Promise.resolve(null),
 ]);
 return {items:pending.results,history:history.results,pendingTotal:counts.pending,historyTotal:counts.total-counts.pending,page:pageIndex,historyPage,pageSize,selected:selected??undefined};
}
const requireCheck=(test,status,message)=>{if(!test)throw new ApiError(status,message)};
const latest=(env,id)=>sql(env,"SELECT id,state,age,submitted FROM manual_age_reviews WHERE member_id=? ORDER BY submitted DESC,rowid DESC LIMIT 1",id).first();
async function account(request,env){
 const m=request.headers.has("authorization")?await telegramMember(env,(await authenticate(request,env)).telegramId):await getWebsiteMember(request,env);
 requireCheck(m&&["pending","active"].includes(m.status),401,"Sign in to Emorva first.");
 return m;
}
async function owner(request,env){
 const f=await founderAccess(request,env);
 requireCheck(f?.memberId,403,"Founder sign-in required.");
 return f.memberId;
}
function jpeg(v){
 if(typeof v!=="string"||v.length<500||v.length>2000000||!/^data:image\/jpeg;base64,[a-zA-Z0-9+/]+={0,2}$/.test(v))return false;
 try{
  const data=atob(v.slice(23));
  return data.startsWith("\xff\xd8\xff")&&data.endsWith("\xff\xd9");
 }catch{return false}
}
export async function onRequestGet(ctx){
 const {request,env}=ctx;
 try{
  if(!ageFlowEnabled(env))return reply({enabled:false});
  if(new URL(request.url).searchParams.has("queue")){
   const actor=await owner(request,env);
   const reviews=await queue(env,actor,new URL(request.url).searchParams);
   const dest=await sql(env,"SELECT chat,confirmed,expires>unixepoch() AS pairPending FROM age_alert_destinations WHERE founder_id=?",actor).first();
   dispatch(ctx);
   return reply({...reviews,connected:!!dest?.chat,pairPending:!!dest?.pairPending,confirmed:!!dest?.confirmed});
  }
  const m=await account(request,env);
  const row=await latest(env,m.id);
  if(row?.state==="pending"&&row.submitted<=cutoff())row.state="expired";
  dispatch(ctx);
  return reply({enabled:true,mode:"manual",linked:!!m.telegram_user_id,state:m.adult_assurance_status==="passed"?"passed":row?.state||"unverified",id:row?.state==="pending"?row.id:undefined});
 }catch(e){return responseError(e)}
}
async function submit(env,m,b){
 requireCheck(b.consent===true&&b.version==="manual-v1",400,"Please accept the age review terms.");
 requireCheck(Number.isInteger(b.age)&&b.age>=18&&b.age<=99,400,"Save your age in your profile first.");
 await sql(env,"UPDATE manual_age_reviews SET state='expired',decided=? WHERE member_id=? AND state='pending' AND submitted<=?",Date.now(),m.id,cutoff()).run();
 const last=await latest(env,m.id);
 requireCheck(last?.state!=="pending",409,"Your review is already pending. Refresh for status.");
 const now=Date.now();
 const consentAgent=b.agentEvidenceConsent===true&&typeof b.matchAgent==="string"&&b.matchAgent.length>0;
 if(consentAgent)requireCheck((await sql(env,eligible,m.id).first())?.agent_id===b.matchAgent,403,"Assigned agent changed. Refresh and choose again.");
 const count=await sql(env,"SELECT count(*) AS n FROM manual_age_reviews WHERE member_id=? AND submitted>?",m.id,now-86400000).first();
 requireCheck(count.n<5,429,"Please wait before sending more photos.");
 requireCheck(jpeg(b.document)&&jpeg(b.selfie)&&b.selfie!==b.document,400,"Choose two different, clear photos.");
 const id=crypto.randomUUID();
 await env.REVIEW_PHOTOS.put(key(id),JSON.stringify({document:b.document,selfie:b.selfie}),{httpMetadata:{contentType:"application/json",cacheControl:"private, no-store"}});
 let result;
 try{
  const insert=sql(env,`INSERT OR IGNORE INTO manual_age_reviews(id,member_id,age,consent_version,submitted,state)
   SELECT ?,m.id,p.age_years,?,?,'pending' FROM members m JOIN member_profiles p ON p.member_id=m.id
   WHERE m.id=? AND p.age_years=? AND ${active}`,id,consentAgent?(b.telegram===true?"manual-v2-agent-telegram":"manual-v2-agent"):(b.telegram===true?"manual-v1-telegram":b.version),now,m.id,b.age);
  if(b.matchAgent){
   const task=sql(env,`INSERT INTO review_tasks(id,kind,applicant,ref,round,agent)
    SELECT ?,'age',member_id,?,'match',agent_id FROM (${eligible}) WHERE agent_id=? AND changes()=1
    AND EXISTS(SELECT 1 FROM sqlite_master WHERE type='trigger' AND name='clearance_hold')`,crypto.randomUUID(),"match:"+id,m.id,b.matchAgent);
   const delay=sql(env,`UPDATE age_alerts SET due=unixepoch()+900 WHERE review_id=? AND kind='pending'
    AND EXISTS(SELECT 1 FROM review_tasks t JOIN members a ON a.id=t.agent AND a.telegram_user_id IS NOT NULL WHERE t.ref=? AND t.round='match')`,id,"match:"+id);
   [result]=await env.DB.batch([insert,task,delay]);
  }else result=await insert.run();
 }catch(e){
  if(!(await sql(env,"SELECT id FROM manual_age_reviews WHERE id=?",id).first()))await env.REVIEW_PHOTOS.delete(key(id));
  throw e;
 }
 if(!result.meta.changes){
  await env.REVIEW_PHOTOS.delete(key(id));
  throw new ApiError(409,"Refresh to check your profile age and review status.");
 }

 return reply({state:"pending",id});
}
async function review(request,env,b){
 const isAgent=b.agent===true;
 const actor=isAgent?(await getWebsiteMember(request,env))?.id:await owner(request,env);
 requireCheck(actor,403,"Reviewer sign-in required.");
 const tasksInstalled=!!await sql(env,"SELECT 1 FROM sqlite_master WHERE type='table' AND name='review_tasks'").first();
 requireCheck(!isAgent||tasksInstalled,403,"Review unavailable.");
 const agentScope="EXISTS(SELECT 1 "+assigned+" WHERE t.agent=? AND t.applicant=m.id AND t.kind='age' AND t.round='match' AND t.ref='match:'||r.id AND t.flagged IS NULL AND t.outcome IS NULL) AND r.consent_version IN ('manual-v2-agent','manual-v2-agent-telegram')";
 const r=await sql(env,`SELECT r.member_id,r.age,p.age_years FROM manual_age_reviews r JOIN members m ON m.id=r.member_id
  LEFT JOIN member_profiles p ON p.member_id=m.id WHERE r.id=? AND r.state='pending' AND r.submitted>? AND m.id<>? AND ${active} AND (${isAgent?agentScope:"1=1"})`,b.id,cutoff(),actor,...(isAgent?[actor]:[])).first();
 requireCheck(r,isAgent?403:409,"Review unavailable. Refresh the list.");
 if(b.action==="view"){
  let obj,photos;
  try{
   obj=await env.REVIEW_PHOTOS.get(key(b.id));
   if(obj)photos=await obj.json();
  }catch{throw new ApiError(503,"Couldn't load private photos. Retry loading.")}
  requireCheck(obj&&jpeg(photos?.document)&&jpeg(photos?.selfie),410,"Images unavailable. Ask for new photos.");
  await sql(env,"INSERT INTO admin_audit(id,actor,action,subject) VALUES(?,?,'age:view',?)",crypto.randomUUID(),actor,b.id).run();
  return reply({document:photos.document,selfie:photos.selfie});
 }
 const pass=b.action==="verify";
 if(pass){
  requireCheck(r.age===r.age_years,409,"Age changed. Request new photos.");
  requireCheck(await env.REVIEW_PHOTOS.head(key(b.id))&&await sql(env,"SELECT 1 FROM admin_audit WHERE actor=? AND subject=? AND action='age:view'",actor,b.id).first(),409,"View both photos before verifying.");
 }
 const state=pass?"passed":"retry";
 const ops=[sql(env,`UPDATE manual_age_reviews SET state=?,decided=?,reviewer=? WHERE id=? AND state='pending' AND submitted>?
  AND EXISTS(SELECT 1 FROM members m LEFT JOIN member_profiles p ON p.member_id=m.id WHERE m.id=? AND ${active} AND (?='retry' OR p.age_years=?))
  AND ${isAgent?"EXISTS(SELECT 1 FROM manual_age_reviews r JOIN members m ON m.id=r.member_id WHERE r.id=manual_age_reviews.id AND "+agentScope+")":"EXISTS(SELECT 1 FROM staged_founder_roles WHERE member_id=?)"}`,state,Date.now(),actor,b.id,cutoff(),r.member_id,state,r.age,actor)];
 const audit=crypto.randomUUID();
 ops.push(sql(env,"INSERT INTO admin_audit(id,actor,action,subject) SELECT ?,?,?,? WHERE changes()=1",audit,actor,"age:"+state,b.id));
 if(tasksInstalled)ops.push(sql(env,"UPDATE review_tasks SET outcome=?,actor=?,seen=NULL WHERE kind='age' AND round='match' AND ref='match:'||? AND applicant=? AND outcome IS NULL AND changes()=1",pass?"approve":"retry",actor,b.id,r.member_id));
 if(pass)ops.push(sql(env,"UPDATE members SET status='active',adult_assurance_status='passed',age_assured_at=datetime('now'),updated_at=datetime('now') WHERE id=? AND EXISTS(SELECT 1 FROM admin_audit WHERE id=?)",r.member_id,audit));
 const memberResultIndex=ops.length-1;
 ops.push(sql(env,"INSERT OR IGNORE INTO age_alerts(review_id,kind,recipient) SELECT id,state,member_id FROM manual_age_reviews WHERE id=? AND consent_version='manual-v2-agent-telegram' AND EXISTS(SELECT 1 FROM admin_audit WHERE id=?)",b.id,audit));
 const out=await env.DB.batch(ops);
 requireCheck(out[0].meta.changes===1&&out[1].meta.changes===1&&(!pass||out[memberResultIndex].meta.changes===1),409,"Review changed. Refresh the list.");
 await env.REVIEW_PHOTOS.delete(key(b.id));
 return reply({state});
}
export async function onRequestPost(ctx){
 const {request,env}=ctx;
 try{
  sameOrigin(request);
  requireCheck(ageFlowEnabled(env)&&env.REVIEW_PHOTOS,503,"Age review unavailable.");
  const b=await bodyJson(request,4050000);
  if(b.action==="pairAlerts"){
   const actor=await owner(request,env);
   const token=Array.from(crypto.getRandomValues(new Uint8Array(24)),x=>x.toString(16).padStart(2,"0")).join("");
   await sql(env,"INSERT INTO age_alert_destinations(founder_id,token,expires) VALUES(?,?,unixepoch()+600) ON CONFLICT(founder_id) DO UPDATE SET token=excluded.token,expires=excluded.expires",actor,token).run();
   return reply({url:"https://t.me/EmorvaBot?start=reviews_"+token});
  }
  if(b.action==="submit"){
   const response=await submit(env,await account(request,env),b);
   dispatch(ctx);return response;
  }
  requireCheck(typeof b.id==="string"&&/^[a-f0-9-]{36}$/.test(b.id),400,"Refresh Emorva to use manual age review.");
  if(b.action==="withdraw"){
   const m=await account(request,env);
   const out=await sql(env,"UPDATE manual_age_reviews SET state='withdrawn',decided=? WHERE member_id=? AND id=? AND state='pending'",Date.now(),m.id,b.id).run();
   requireCheck(out.meta.changes===1,409,"Refresh your review status.");
   await env.REVIEW_PHOTOS.delete(key(b.id));
   return reply({state:"withdrawn"});
  }
  requireCheck(["view","verify","retry"].includes(b.action),400,"Choose a review action.");
  try{return await review(request,env,b)}finally{if(b.action!=="view")dispatch(ctx)}
 }catch(e){return responseError(e)}
}
