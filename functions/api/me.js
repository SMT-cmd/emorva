import {agentNetworkEnabled,agentNetworkReady,networkAssignment} from "../_lib/agent-network.js";
import {hasLinkedTelegram,introTelegramRequired,requireIntroTelegram} from "../_lib/intro-telegram.js";
import {introExchangeEnabled} from "../_lib/intro-exchange.js";
import {isWebsiteCandidate,linkedRequests} from "../_lib/website-connections.js";
import {directConnectionsEnabled,isDirectConnectionFounder,directFounderReady} from "../_lib/founder-direct-connections.js";
import {founderCreditState} from "../_lib/founder-credits.js";
import {memberSession} from "../_lib/member.js";
import {bodyJson,ApiError,responseError} from "../_lib/auth.js";
import {canonicalLga,canonicalState} from "../../shared/nigeria-locations.ts";
import {CATALOG} from "../_lib/catalog.js";
const valid=new Set(CATALOG.map(x=>x.id));
const genders=new Set(["male","female","nonbinary","prefer_not_to_say"]);
const reply=x=>Response.json(x,{headers:{"cache-control":"no-store"}});
async function matchReviewPending(env,memberId){
 if(!await env.DB.prepare("SELECT 1 FROM sqlite_master WHERE type='trigger' AND name='clearance_hold'").bind().first())return false;
 return !!await env.DB.prepare("SELECT 1 FROM review_tasks t JOIN manual_age_reviews r ON r.id=substr(t.ref,7) AND r.member_id=t.applicant WHERE t.applicant=? AND t.round='match' AND r.state='passed' AND coalesce(t.outcome,'')<>'approve'").bind(memberId).first();
}
export async function onRequestGet({request,env}){
 try{
  const m=await memberSession(request,env);
  const [profile,intents,wallets,founderCredits]=await Promise.all([
   env.DB.prepare("SELECT public_name,age_years,gender,city,state_region,local_government,area,bio,visibility,permits_invites FROM member_profiles WHERE member_id=?").bind(m.id).first(),
   env.DB.prepare("SELECT intent_id FROM member_intents WHERE member_id=? AND enabled=1").bind(m.id).all(),
   env.DB.prepare("SELECT kind,currency,balance,reserved FROM wallets WHERE member_id=?").bind(m.id).all(),
   founderCreditState(env,m.id)
  ]);
  const direct=directConnectionsEnabled(env);
  const founderFreeConnections=direct&&directFounderReady(env)?await isDirectConnectionFounder(env,m.id):false;
  const agentNetwork=agentNetworkEnabled(env);
  let agentNetworkAssignment="unavailable";
  if(agentNetwork&&agentNetworkReady(env)){
   const current=await networkAssignment(env,m.id);
   if(current)agentNetworkAssignment="active";
   else if(!await env.DB.prepare("SELECT member_id FROM referral_credit_members WHERE member_id=?").bind(m.id).first())agentNetworkAssignment="unassigned";
  }
  let waiting=false;
  if(profile?.visibility==="hidden"){
   try{waiting=!!await env.DB.prepare("SELECT 1 FROM discovery_waiting WHERE member_id=?").bind(m.id).first();}
   catch(error){if(!String(error).includes("no such table: discovery_waiting"))throw error;}
  }
  return reply({id:m.id,discoveryWaiting:!!waiting,...(await matchReviewPending(env,m.id)?{matchmakingReviewPending:true}:{}),founderCredits,...(agentNetwork?{agentNetwork:true,agentNetworkAssignment}:{}),...(direct?{directConnections:true,founderFreeConnections}:{}),status:m.status,ageAssurance:m.adult_assurance_status,identityVerification:m.identity_status,...(introTelegramRequired(env)?{telegramOnboarding:{linked:hasLinkedTelegram(m)}}:{}),introExchangeAvailable:introExchangeEnabled(env)&&(isWebsiteCandidate(request,env)||linkedRequests(request,env,m)),telegramAlbumEnabled:env.TELEGRAM_PROFILE_ALBUM_ENABLED==="true"&&env.MEMBER_BLOCKING_GUARDS_REQUIRED==="true",profile:profile||null,intents:(intents.results||[]).map(x=>x.intent_id),wallets:wallets.results||[]});
 }catch(e){return responseError(e)}
}
export async function onRequestPost({request,env}){
 try{
  const m=await memberSession(request,env),data=await bodyJson(request);
  if(data.action==="enableDiscovery"){
   if(data.confirmed!==true||m.status!=="active"||m.adult_assurance_status!=="passed"||!hasLinkedTelegram(m))throw new ApiError(403,"Finish your age check and link Telegram first.");
   await env.DB.prepare("INSERT OR IGNORE INTO discovery_waiting(member_id) SELECT member_id FROM member_profiles WHERE member_id=? AND visibility='hidden'").bind(m.id).run();
   return reply({ok:true,...(await matchReviewPending(env,m.id)?{matchmakingReviewPending:true}:{})});
  }
  const suppliedState=data.stateRegion===undefined?null:typeof data.stateRegion==="string"?data.stateRegion.trim():false;
  const stateRegion=suppliedState?canonicalState(suppliedState):suppliedState;
  const suppliedLga=data.localGovernment===undefined?null:typeof data.localGovernment==="string"?data.localGovernment.trim():false;
  const lga=suppliedLga?canonicalLga(stateRegion||"",suppliedLga):suppliedLga;
  if(suppliedState===false||suppliedLga===false||(suppliedState&&!stateRegion)||(suppliedLga&&!lga))
   throw new ApiError(400,"Choose a state and local government area from the list.");
  const gender=data.gender===undefined||data.gender===null?null:typeof data.gender==="string"&&genders.has(data.gender)?data.gender:false;
  if(gender===false)throw new ApiError(400,"Choose a valid gender for your profile.");
  const name=String(data.name||"").trim(),city=String(data.city||"").trim()||stateRegion||"",area=String(data.area||"").trim(),bio=String(data.bio||"").trim(),age=Number(data.age);
  if(stateRegion===false||stateRegion?.length>60||(stateRegion&&stateRegion.length<2)||name.length<2||name.length>40||city.length<2||city.length>60||area.length>60||bio.length>400||!Number.isInteger(age)||age<18||age>99)throw new ApiError(400,"Enter a valid adult age, name and city.");
  if(!Array.isArray(data.intents)||data.intents.length>valid.size||data.intents.some(x=>typeof x!=="string"||!valid.has(x)))throw new ApiError(400,"Choose valid connection intentions.");
  // Self-declared ages and purchased credits never count as verification.
  const wantsDiscovery=m.status==="active"&&m.adult_assurance_status==="passed"&&data.discoverable===true;
  const matchmakingReviewPending=await matchReviewPending(env,m.id);
  const publish=wantsDiscovery&&!matchmakingReviewPending;
  if(publish)requireIntroTelegram(env,m);
  if(publish&&!data.intents.length)throw new ApiError(400,"Choose an interest to appear in Discover.");
  await env.DB.batch([
   env.DB.prepare("INSERT INTO member_profiles (member_id,public_name,age_years,gender,city,state_region,local_government,area,bio,visibility,permits_invites) VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(member_id) DO UPDATE SET public_name=excluded.public_name,age_years=excluded.age_years,gender=COALESCE(excluded.gender,member_profiles.gender),city=excluded.city,state_region=COALESCE(excluded.state_region,member_profiles.state_region),local_government=COALESCE(excluded.local_government,member_profiles.local_government),area=excluded.area,bio=excluded.bio,visibility=excluded.visibility,permits_invites=excluded.permits_invites,updated_at=datetime('now')").bind(m.id,name,age,gender,city,stateRegion,lga,area,bio,publish?"discovery":"hidden",publish?1:0),
   env.DB.prepare("DELETE FROM member_intents WHERE member_id=?").bind(m.id),
   ...[...new Set(data.intents)].map(x=>env.DB.prepare("INSERT INTO member_intents(member_id,intent_id) VALUES (?,?)").bind(m.id,x)),
   ...(!publish&&(data.autoDiscovery===true||wantsDiscovery)?[env.DB.prepare("INSERT OR IGNORE INTO discovery_waiting(member_id) VALUES (?)").bind(m.id)]:[])
  ]);
  return reply({ok:true,discoverable:publish,...(matchmakingReviewPending?{matchmakingReviewPending:true}:{}),needsAgeAssurance:m.adult_assurance_status!=="passed"});
 }catch(e){return responseError(e)}
}
