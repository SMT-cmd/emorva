import {historicalAgentInviteEligible} from './telegram-agent-assistant.js';
import {memberGuideInstalled} from './telegram-member-guide.js';
const deadline=1799362800000;
// Sole confirmed no-transport invocation, not a generic retry window.
export const historicalGuideNoTransportIncident=1798536085012;
const lower="unixepoch('2026-12-27T14:35:00Z')",upper="unixepoch('2026-12-29T09:12:00Z')";
const tables=(env,name)=>env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").bind(name).first();
const installed=async env=>!!env.DB&&!!await tables(env,'staged_telegram_historical_guide_invites');
const key='historical-guide-v1';
const validChat=chat=>typeof chat==='string'&&/^[1-9][0-9]{0,15}$/.test(chat)&&Number.isSafeInteger(Number(chat));
export async function recordHistoricalGuideStop(env,chat,now=Date.now()){
 if(!validChat(chat)||!await installed(env))return;
 await env.DB.prepare('INSERT OR IGNORE INTO staged_telegram_historical_guide_stops(chat_id,stopped_ms) VALUES(?,?)').bind(chat,now).run();
}
// The historical binding evidence comes from the verified bot-fallback-only
// window. It is not derived from channel membership, a contact list, or a
// Telegram profile. Claimed and approved dates and current link must all match.
const kind=`CASE WHEN EXISTS(SELECT 1 FROM staged_agent_applications p WHERE p.member_id=m.id AND p.state='approved') THEN 'agent' ELSE 'member' END`;
const eligibility=`m.telegram_user_id IS NOT NULL AND m.status IN ('pending','active') AND m.identity_status<>'rejected'
 AND NOT EXISTS(SELECT 1 FROM staged_founder_roles f WHERE f.member_id=m.id)
 AND (EXISTS(SELECT 1 FROM staged_agent_applications p WHERE p.member_id=m.id AND p.state='approved') OR
 (m.status='pending' AND m.adult_assurance_status<>'failed' AND NOT EXISTS(SELECT 1 FROM staged_agent_applications p WHERE p.member_id=m.id)))
 AND EXISTS(SELECT 1 FROM staged_telegram_account_links l WHERE l.web_member_id=m.id AND l.claimed_telegram_id=m.telegram_user_id
  AND l.claimed_at>=${lower} AND l.approved_at>=l.claimed_at AND l.approved_at<${upper})

 AND NOT EXISTS(SELECT 1 FROM staged_telegram_historical_guide_stops s WHERE s.chat_id=m.telegram_user_id)
 AND NOT EXISTS(SELECT 1 FROM staged_telegram_member_guides g WHERE g.chat_id=m.telegram_user_id OR g.member_id=m.id)
 AND NOT EXISTS(SELECT 1 FROM staged_telegram_member_guide_actions g WHERE g.chat_id=m.telegram_user_id)
 AND NOT EXISTS(SELECT 1 FROM staged_telegram_agent_assistant a WHERE a.agent_id=m.id OR a.owner_telegram_id=m.telegram_user_id)
 AND NOT EXISTS(SELECT 1 FROM staged_telegram_agent_commands a WHERE a.agent_id=m.id)
 AND NOT EXISTS(SELECT 1 FROM staged_telegram_agent_checkins a WHERE a.agent_id=m.id OR a.owner_telegram_id=m.telegram_user_id)`;
const notClaimed=' AND NOT EXISTS(SELECT 1 FROM staged_telegram_historical_guide_invites r WHERE r.member_id=m.id OR r.chat_id=m.telegram_user_id)';
const isStillEligible=async(env,r)=>r.kind==='agent'?historicalAgentInviteEligible(env,r.member_id,r.chat_id):env.TELEGRAM_MEMBER_NOTIFICATIONS_ENABLED==='true'&&await memberGuideInstalled(env);
export async function historicalGuideInviteStatus(env){
 if(!await installed(env))return null;
 return env.DB.prepare(`SELECT (SELECT claims FROM staged_telegram_historical_invite_budget WHERE key=?) attempted,
 count(delivered_ms) delivered,count(*) FILTER(WHERE delivered_ms IS NULL) unconfirmed,
 count(*) FILTER(WHERE kind='agent') agentAttempts,count(*) FILTER(WHERE kind='member') memberAttempts
 FROM staged_telegram_historical_guide_invites`).bind(key).first();
}
export async function historicalGuideInvites(env,{now=Date.now(),transport=fetch}={}){
 const counts={attempted:0,delivered:0};
 if(now>=deadline||!env.TELEGRAM_BOT_TOKEN||!await installed(env))return counts;
 const budget=await env.DB.prepare('SELECT claims FROM staged_telegram_historical_invite_budget WHERE key=?').bind(key).first();
 const remaining=5-(budget?.claims??5);if(remaining<=0)return counts;
 const {results}=await env.DB.prepare(`SELECT m.id member_id,m.telegram_user_id chat_id,${kind} kind FROM members m WHERE ${eligibility} ${notClaimed} ORDER BY m.id LIMIT 5`).bind().all();
 for(const r of results){
  if(counts.attempted>=remaining||!validChat(r.chat_id)||!await isStillEligible(env,r))continue;
  // Recheck the full fixed predicate at the durable claim. The database cap
  // is authoritative even across concurrent/replayed signed operator calls.
  let claim;
  try{claim=await env.DB.prepare(`INSERT OR IGNORE INTO staged_telegram_historical_guide_invites(member_id,chat_id,kind,attempted_ms)
  SELECT m.id,m.telegram_user_id,${kind},? FROM members m WHERE m.id=? AND m.telegram_user_id=? AND ${kind}=? AND ${eligibility} ${notClaimed}
  AND (SELECT claims FROM staged_telegram_historical_invite_budget WHERE key=?)<5 RETURNING member_id,chat_id,kind`).bind(now,r.member_id,r.chat_id,r.kind,key).first()}catch{continue}
  if(claim?.member_id!==r.member_id||claim.chat_id!==r.chat_id||claim.kind!==r.kind)continue;
  // Account relink/stop/current guide may happen even after claiming. Check
  // the same predicate except its own receipt before the fixed external send.
  const last=await env.DB.prepare(`SELECT m.id FROM members m WHERE m.id=? AND m.telegram_user_id=? AND ${kind}=? AND ${eligibility}`).bind(r.member_id,r.chat_id,r.kind).first();
  if(!last||!await isStillEligible(env,r))continue;
  counts.attempted++;
  if(await sendInvite(env,r,transport)){
   await env.DB.prepare('UPDATE staged_telegram_historical_guide_invites SET delivered_ms=? WHERE member_id=? AND chat_id=? AND attempted_ms=? AND delivered_ms IS NULL').bind(now,r.member_id,r.chat_id,now).run();counts.delivered++;
  }
 }
 return counts;
}

async function sendInvite(env,r,transport){
  const agent=r.kind==='agent',text=agent?'Hey! 💜 Need a hand setting EmorvaBot up in your group or channel? Open your agent assistant if you’d like help. You can ignore this message; no follow-up is scheduled.':'Hey! 💜 Need help finishing your Emorva setup? Choose your next step if you’d like help, or ignore this message. No follow-up is scheduled.';
  const buttons=agent?[[{text:'Open agent assistant',url:'https://t.me/EmorvaBot?start=agent'}]]:[[{text:'Choose my next step',callback_data:'member-guide:choose'}],[{text:'No thanks',callback_data:'member-guide:stop'}]];
  try{
   const response=await transport('https://api.telegram.org/bot'+env.TELEGRAM_BOT_TOKEN+'/sendMessage',{method:'POST',headers:{'content-type':'application/json'},signal:AbortSignal.timeout(4000),redirect:'manual',body:JSON.stringify({chat_id:Number(r.chat_id),text,protect_content:true,disable_notification:true,disable_web_page_preview:true,reply_markup:{inline_keyboard:buttons}})});
   const v=await response.json().catch(()=>null);
   return !!(response.ok&&v?.ok===true&&v.result?.chat?.type==='private'&&String(v.result.chat.id)===r.chat_id&&Number.isSafeInteger(v.result.message_id)&&v.result.message_id>0);
  }catch{return false;/* No retries or identifiers in logs. */}
}

export async function historicalGuideRecoveryStatus(env){
 if(!await installed(env)||!await tables(env,'staged_telegram_historical_guide_recovery_run'))return null;
 return env.DB.prepare(`SELECT (SELECT count(*) FROM staged_telegram_historical_guide_recovery_run) runs,
 count(*) claimed,count(delivered_ms) delivered,count(*) FILTER(WHERE delivered_ms IS NULL) unconfirmed
 FROM staged_telegram_historical_guide_recovery`).bind().first();
}
export async function recoverHistoricalGuideInvites(env,{now=Date.now(),transport=fetch}={}){
 const counts={attempted:0,delivered:0};
 const incident=historicalGuideNoTransportIncident;
 if(now<=incident||now>=deadline||!env.TELEGRAM_BOT_TOKEN||!await installed(env)||!await tables(env,'staged_telegram_historical_guide_recovery_run'))return counts;
 // Human-verified incident: exactly one successful invocation returned
 // attempted=0 and delivered=0, despite these five trigger-accounted claims.
 // Never infer that from delivered=NULL alone. Lock the entire one-time run
 // to the exact existing timestamp and complete previously verified cohort.
 const run=await env.DB.prepare(`INSERT OR IGNORE INTO staged_telegram_historical_guide_recovery_run(original_attempt_ms,started_ms)
 SELECT ?,? WHERE (SELECT claims FROM staged_telegram_historical_invite_budget WHERE key=?)=5
 AND (SELECT count(*) FROM staged_telegram_historical_guide_invites)=5
 AND (SELECT count(*) FROM staged_telegram_historical_guide_invites WHERE attempted_ms=? AND delivered_ms IS NULL)=5
 AND (SELECT count(*) FROM staged_telegram_historical_guide_invites WHERE attempted_ms=? AND kind='agent')=2
 AND (SELECT count(*) FROM staged_telegram_historical_guide_invites WHERE attempted_ms=? AND kind='member')=3
 RETURNING original_attempt_ms`).bind(incident,now,key,incident,incident,incident).first();
 if(run?.original_attempt_ms!==incident)return counts;
 const {results}=await env.DB.prepare(`SELECT r.member_id,r.chat_id,r.kind FROM staged_telegram_historical_guide_invites r JOIN members m ON m.id=r.member_id AND m.telegram_user_id=r.chat_id
 WHERE r.attempted_ms=? AND r.delivered_ms IS NULL AND ${kind}=r.kind AND ${eligibility} ORDER BY r.member_id LIMIT 5`).bind(incident).all();
 for(const r of results){
  if(!validChat(r.chat_id)||!await isStillEligible(env,r))continue;
  const claim=await env.DB.prepare(`INSERT OR IGNORE INTO staged_telegram_historical_guide_recovery(original_attempt_ms,member_id,chat_id,kind,claimed_ms)
  SELECT r.attempted_ms,r.member_id,r.chat_id,r.kind,? FROM staged_telegram_historical_guide_invites r JOIN members m ON m.id=r.member_id AND m.telegram_user_id=r.chat_id
  WHERE r.attempted_ms=? AND r.member_id=? AND r.chat_id=? AND r.kind=? AND r.delivered_ms IS NULL AND ${kind}=r.kind AND ${eligibility}
  RETURNING member_id,chat_id,kind`).bind(now,incident,r.member_id,r.chat_id,r.kind).first();
  if(claim?.member_id!==r.member_id||claim.chat_id!==r.chat_id||claim.kind!==r.kind)continue;
  if(!await isStillEligible(env,r))continue;
  const last=await env.DB.prepare(`SELECT m.id FROM members m WHERE m.id=? AND m.telegram_user_id=? AND ${kind}=? AND ${eligibility}`).bind(r.member_id,r.chat_id,r.kind).first();
  if(!last)continue;
  counts.attempted++;
  if(await sendInvite(env,r,transport)){
   await env.DB.batch([
    env.DB.prepare('UPDATE staged_telegram_historical_guide_recovery SET delivered_ms=? WHERE member_id=? AND chat_id=? AND original_attempt_ms=? AND claimed_ms=? AND delivered_ms IS NULL').bind(now,r.member_id,r.chat_id,incident,now),
    env.DB.prepare('UPDATE staged_telegram_historical_guide_invites SET delivered_ms=? WHERE member_id=? AND chat_id=? AND attempted_ms=? AND delivered_ms IS NULL').bind(now,r.member_id,r.chat_id,incident)
   ]);counts.delivered++;
  }
 }
 return counts;
}
