import {agentReleaseEnv} from "./agent-release-config.js";
import {crownScheduleEnv} from "./crown-onboarding-schedule.js";
import {crownCommunityUrl} from "../../shared/crown-community.ts";
import {privateBotSender} from "./telegram-album.js";

const ready=env=>agentReleaseEnv(env,"EMORVA_COMMUNITY_MEMBERSHIP_SCHEMA")==="ready";
const channel=(label,value)=>{
 const href=crownCommunityUrl(value);
 if(!href)return null;
 const path=new URL(href).pathname.slice(1);
 // Public channel usernames support getChatMember. Invite links alone don't
 // reveal a reliable chat ID and must not be used for membership lookups.
 return /^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(path)?{label,href,id:"@"+path.toLowerCase()}:null;
};
// Read only the authenticated member's last confirmed join. Never contact
// Telegram from a public page load, expose another member's state, or block
// entry when the optional community storage is temporarily unavailable.
export async function hasConfirmedCommunityJoin(env,memberId,url){
 if(!ready(env)||!env.DB||!memberId)return false;
 const c=channel("",url);
 if(!c)return false;
 try{
  const row=await env.DB.prepare("SELECT state FROM staged_telegram_community_invitations WHERE member_id=? AND channel=?").bind(memberId,c.id).first();
  return row?.state==="joined";
 }catch{return false;}
}
export function telegramMembershipState(result){
 if(!result||typeof result!=="object")return "unknown";
 if(["creator","administrator","member"].includes(result.status)||(result.status==="restricted"&&result.is_member===true))return "joined";
 if(["left","kicked"].includes(result.status)||(result.status==="restricted"&&result.is_member===false))return "offered";
 return "unknown";
}
async function membership(token,id,user,transport){
 try{
  const response=await transport("https://api.telegram.org/bot"+token+"/getChatMember",{
   method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({chat_id:id,user_id:Number(user)}),signal:AbortSignal.timeout(5000)
  });
  const data=await response.json().catch(()=>null);
  if(!response.ok||data?.ok!==true||data.result?.user?.id!==Number(user))return "unknown";
  return telegramMembershipState(data.result);
 }catch{return "unknown";}
}
async function eligibleChannels(env,user){
 const db=env.DB;
 const member=await db.prepare("SELECT m.id FROM members m WHERE m.telegram_user_id=? AND m.status='active' AND m.adult_assurance_status='passed' AND NOT EXISTS(SELECT 1 FROM staged_agent_applications a WHERE a.member_id=m.id AND a.state='approved') AND NOT EXISTS(SELECT 1 FROM staged_founder_roles f WHERE f.member_id=m.id)").bind(user).first();
 if(!member)return null;
 const channels=[];
 const main=channel("Emorva community",agentReleaseEnv(env,"EMORVA_COMMUNITY_TELEGRAM_URL"));
 if(main)channels.push(main);
 const crown=channel("Emorva Crown",crownScheduleEnv(env,"CROWN_COMMUNITY_TELEGRAM_URL"));
 const round=crownScheduleEnv(env,"CROWN_SCHEDULED_ROUND_ID");
 if(crown&&round&&env.CROWN_BUILD_WAVE_DB){
  const entry=await env.CROWN_BUILD_WAVE_DB.prepare("SELECT 1 AS yes FROM crown_entries e JOIN crown_rounds r ON r.id=e.round_id WHERE e.member_id=? AND e.round_id=? AND e.withdrawn_ms IS NULL AND r.enabled=1 AND r.opens_ms<=? AND r.closes_ms>?").bind(member.id,round,Date.now(),Date.now()).first().catch(()=>null);
  if(entry)channels.push(crown);
 }
 return {memberId:member.id,channels};
}
/** Returns buttons for a one-time optional community message only.
 * Never interrupts onboarding or sends to agents, unauthenticated users or group chats.
 * A failed provider check is not evidence the member has left the channel.
 */
export async function telegramCommunityInvite(env,message,{manual=false,transport=fetch,now=Date.now()}={}){
 if(!ready(env)||!env.TELEGRAM_BOT_TOKEN||!env.DB)return null;
 const user=privateBotSender(message);
 if(!user||message.forward_origin||message.forward_date||message.via_bot||message.sender_chat)return null;
 const eligible=await eligibleChannels(env,user);
 if(!eligible||!eligible.channels.length)return null;
 const {memberId,channels}=eligible,db=env.DB,buttons=[];
 let pending=false;
 for(const c of channels){
  const row=await db.prepare("SELECT state,checked_ms FROM staged_telegram_community_invitations WHERE member_id=? AND channel=?").bind(memberId,c.id).first();
  if(row?.state==="joined")continue;
  if(!manual&&row&&(row.state==="offered"||now-row.checked_ms<6*60*60*1000))continue;
  if(manual&&row?.state==="checking"&&now-row.checked_ms<15000){pending=true;continue;}
  const claim=await db.prepare("INSERT INTO staged_telegram_community_invitations(member_id,channel,state,checked_ms) VALUES(?,?,'checking',?) ON CONFLICT(member_id,channel) DO UPDATE SET state='checking',checked_ms=excluded.checked_ms WHERE state<>'joined' AND checked_ms=?").bind(memberId,c.id,now,row?.checked_ms??-1).run();
  if(claim.meta?.changes!==1)continue;
  const state=await membership(env.TELEGRAM_BOT_TOKEN,c.id,user,transport);
  await db.prepare("UPDATE staged_telegram_community_invitations SET state=? WHERE member_id=? AND channel=? AND state='checking' AND checked_ms=?").bind(state,memberId,c.id,now).run();
  if(state==="offered")buttons.push([{text:"Join "+c.label,url:c.href}]);
  if(state==="unknown")pending=true;
 }
 if(buttons.length){buttons.push([{text:"I’ve joined",callback_data:"community-check"}]);return {text:"Stay connected with Emorva for updates and announcements. Join our official Telegram "+(buttons.length>2?"channels.":"channel."),keyboard:{inline_keyboard:buttons}};}
 if(manual)return {text:pending?"Membership verification is temporarily unavailable. You can try again later.":"You’re all set. Thanks for being part of Emorva."};
 return null;
}
