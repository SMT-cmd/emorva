import {ApiError} from "./auth.js";
import {slugOK} from "./crown-entries.js";
import {hasExpandedCrownPrizeRules,hasOriginalCrownPrizeRules} from "../../shared/crown-prizes.ts";
// One compact, non-secret binding avoids exceeding Pages environment limits.
const crownScheduleKeys=new Set(["CROWN_SCHEDULE_SCHEMA","CROWN_SCHEDULE_ENABLED","CROWN_SCHEDULED_ROUND_ID","CROWN_SCHEDULED_RULES_SHA256","CROWN_SCHEDULED_OWNER_RULES","CROWN_SCHEDULED_PRIZE_FUNDED","CROWN_SCHEDULED_PAID_PROVIDER_APPROVAL","CROWN_COMMUNITY_TELEGRAM_URL"]);
export function crownScheduleEnv(env,key){
 if(!env||!crownScheduleKeys.has(key))return undefined;
 if(env[key]!==undefined)return typeof env[key]==="string"?env[key]:undefined;
 const raw=env.CROWN_SCHEDULE_CONFIG;
 if(typeof raw!=="string"||raw.length>2048)return undefined;
 try{
  const config=JSON.parse(raw);
  if(!config||Array.isArray(config)||typeof config!=="object"||Object.keys(config).some(k=>!crownScheduleKeys.has(k)||typeof config[k]!=="string"))return undefined;
  return Object.hasOwn(config,key)?config[key]:undefined;
 }catch{return undefined;}
}
export const minimumOnboardingMs=72*60*60*1000;
export const isScheduledCrown=(env,round)=>crownScheduleEnv(env,"CROWN_SCHEDULE_SCHEMA")==="ready"&&crownScheduleEnv(env,"CROWN_SCHEDULE_ENABLED")==="approved"&&
 typeof crownScheduleEnv(env,"CROWN_SCHEDULED_ROUND_ID")==="string"&&crownScheduleEnv(env,"CROWN_SCHEDULED_ROUND_ID")!=="christmas-2026"&&round?.id===crownScheduleEnv(env,"CROWN_SCHEDULED_ROUND_ID");
const sql=(db,q,...args)=>db.prepare(q).bind(...args);
export const scheduleFlag=env=>env.CROWN_PAYMENT_ROUTE==="paystack-direct"&&crownScheduleEnv(env,"CROWN_SCHEDULED_OWNER_RULES")==="approved"&&crownScheduleEnv(env,"CROWN_SCHEDULED_PRIZE_FUNDED")==="approved"&&isScheduledCrown(env,{id:crownScheduleEnv(env,"CROWN_SCHEDULED_ROUND_ID")})&&slugOK(crownScheduleEnv(env,"CROWN_SCHEDULED_ROUND_ID"));
const hash=async text=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(text))),n=>n.toString(16).padStart(2,"0")).join("");
const lines=round=>[
 "Contestant onboarding opens: "+new Date(round.opens_ms).toISOString()+".",
 "Entries and voting close: "+new Date(round.closes_ms).toISOString()+" (exclusive).",
 "Voting start will be announced separately after at least 72 hours of free onboarding. Registration remains open through closing.",
 "Voting price: NGN 50.00 per vote; 2 to 1,000 whole votes per checkout.",
 "Contest qualification: 1500 confirmed on-time votes."
];
export function approvedFutureRules(env,round,content){
 return scheduleFlag(env)&&isScheduledCrown(env,round)&&Number.isSafeInteger(round.opens_ms)&&Number.isSafeInteger(round.closes_ms)&&
 round.closes_ms>round.opens_ms+minimumOnboardingMs&&typeof content==="string"&&content.length<=12000&&
 lines(round).every(line=>content.split(/\r?\n/).filter(x=>x===line).length===1)&&
 (hasOriginalCrownPrizeRules(content)||hasExpandedCrownPrizeRules(content));
}
export async function readCrownSchedule(db,env,round){
 if(round?.id==="christmas-2026"||!isScheduledCrown(env,round))return null;
 if(!scheduleFlag(env))throw new ApiError(503,"Competition unavailable.");
 const s=await sql(db,"SELECT onboarding_opens_ms,closes_ms,voting_opens_ms FROM crown_onboarding_schedule WHERE round_id=?",round.id).first();
 if(!s||s.onboarding_opens_ms!==round.opens_ms||s.closes_ms!==round.closes_ms||
   s.closes_ms<=s.onboarding_opens_ms+minimumOnboardingMs||
   (s.voting_opens_ms!==null&&(!Number.isSafeInteger(s.voting_opens_ms)||s.voting_opens_ms<s.onboarding_opens_ms+minimumOnboardingMs||s.voting_opens_ms>=s.closes_ms)))
  throw new ApiError(503,"Competition schedule unavailable.");
 return s;
}
export async function crownVotingWindow(db,env,round,now){
 const schedule=await readCrownSchedule(db,env,round);
 if(!schedule)return {opensMs:round.opens_ms,open:now>=round.opens_ms&&now<round.closes_ms};
 const opensMs=schedule.voting_opens_ms;
 return {opensMs,open:opensMs!==null&&now>=opensMs&&now<round.closes_ms&&crownScheduleEnv(env,"CROWN_SCHEDULED_PAID_PROVIDER_APPROVAL")==="approved"};
}
export async function createCrownSchedule({db,env,actor,body,now}){
 if(!actor||body.confirmSchedule!==true||!scheduleFlag(env))throw new ApiError(403,"Future round scheduling is unavailable.");
 const round={id:crownScheduleEnv(env,"CROWN_SCHEDULED_ROUND_ID"),opens_ms:body.opensMs,closes_ms:body.closesMs};
 if(body.id!==round.id||!approvedFutureRules(env,round,body.rules)||round.opens_ms<now||round.closes_ms>now+366*86400000||
   !/^[a-f0-9]{64}$/.test(crownScheduleEnv(env,"CROWN_SCHEDULED_RULES_SHA256")||"")||await hash(body.rules)!==crownScheduleEnv(env,"CROWN_SCHEDULED_RULES_SHA256"))
  throw new ApiError(400,"Choose the approved future opening, closing and exact published rules.");
 const out=await db.batch([
  sql(db,`INSERT OR IGNORE INTO crown_rounds(id,opens_ms,closes_ms,enabled)
   SELECT ?,?,?,1 WHERE NOT EXISTS(SELECT 1 FROM crown_rounds WHERE enabled=1 AND opens_ms<? AND closes_ms>?)`,
   round.id,round.opens_ms,round.closes_ms,round.closes_ms,round.opens_ms),
  sql(db,"INSERT INTO crown_live_rules(round_id,content,digest,opens_ms,closes_ms,published_ms) SELECT ?,?,?,?,?,? WHERE changes()=1",round.id,body.rules,crownScheduleEnv(env,"CROWN_SCHEDULED_RULES_SHA256"),round.opens_ms,round.closes_ms,now),
  sql(db,"INSERT INTO crown_onboarding_schedule(round_id,onboarding_opens_ms,closes_ms,selected_by) SELECT ?,?,?,? WHERE changes()=1",round.id,round.opens_ms,round.closes_ms,actor)
 ]);
 if(out.at(-1)?.meta?.changes!==1)throw new ApiError(409,"This round already exists or overlaps another contest.");
}
export async function selectCrownVotingStart({db,env,round,actor,body,now}){
 if(!actor||body.confirmVotingStart!==true||!isScheduledCrown(env,round)||!scheduleFlag(env)||
    crownScheduleEnv(env,"CROWN_SCHEDULED_PAID_PROVIDER_APPROVAL")!=="approved")throw new ApiError(403,"Voting start awaits separate approval.");
 const s=await readCrownSchedule(db,env,round),start=body.votingOpensMs;
 if(now<s.onboarding_opens_ms||!Number.isSafeInteger(start)||start<now||start<s.onboarding_opens_ms+minimumOnboardingMs||start>=s.closes_ms)
  throw new ApiError(400,"Choose a voting start at least 72 hours after onboarding opens, before the close.");
 const out=await sql(db,`UPDATE crown_onboarding_schedule SET voting_opens_ms=?,voting_selected_by=?,voting_selected_ms=?
 WHERE round_id=? AND voting_opens_ms IS NULL`,start,actor,now,round.id).run();
 if(out.meta?.changes!==1)throw new ApiError(409,"Voting start was already selected.");
}
// Only for future Crown contestants; do not require public matchmaking visibility,
// private media sharing, or a separate purchase to enter.
export async function crownContestantReady(env,member){
 if(!member)return {ready:false,next:"signup"};
 const p=await sql(env.DB,"SELECT gender,age_years,public_name,city FROM member_profiles WHERE member_id=?",member.id).first();
 // A known male member is a supporter, not a contestant with incomplete onboarding.
 if(p?.gender==="male")return {ready:false,next:"supporter"};
 if(p?.gender!=="female"||!(p.age_years>=18&&p.age_years<=99)||typeof p.public_name!=="string"||p.public_name.trim().length<2||typeof p.city!=="string"||p.city.trim().length<2)
  return {ready:false,next:"profile"};
 if(member.status!=="active"||member.adult_assurance_status!=="passed")return {ready:false,next:"age"};
 if(!member.telegram_user_id)return {ready:false,next:"telegram"};
 const hasPhoto=await sql(env.DB,`SELECT 1 AS yes FROM staged_telegram_album_upload_consent c
 JOIN telegram_profile_album_files f ON f.member_id=c.member_id AND f.telegram_user_id=c.telegram_user_id AND f.media_type='photo'
 WHERE c.member_id=? AND c.telegram_user_id=? AND c.accepted_at IS NOT NULL AND c.accepted_after_message_id IS NOT NULL
 AND f.telegram_message_id>c.accepted_after_message_id LIMIT 1`,member.id,member.telegram_user_id).first();
 return hasPhoto?{ready:true}:{ready:false,next:"media"};
}
