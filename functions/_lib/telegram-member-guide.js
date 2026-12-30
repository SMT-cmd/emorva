import {privateBotSender} from './telegram-album.js';
import {crownScheduleEnv} from './crown-onboarding-schedule.js';
const origin='https://emorva.afrinethub.com.ng',day=86400000;
// The existing signed engagement operator is authorized only through Jan 7.
export const memberGuideReminderDeadline=1799362800000;
const goals={match:{label:'Matchmaking',path:'/app?view=profile',join:'/sign-in/email?mode=signup&return=%2Fapp'},crown:{label:'Enter Crown',path:'/crown#join-crown',join:'/crown#join-crown'},vote:{label:'Vote in Crown',path:'/crown#leaderboard',join:'/crown#leaderboard'}};
const allowed=(message)=>privateBotSender(message)&&!message.forward_origin&&!message.forward_date&&!message.via_bot&&!message.sender_chat;
const button=(text,callback_data)=>({text,callback_data});
const url=(text,path)=>({text,url:origin+path});
const options=[button('💞 Matchmaking','member-guide:match'),button('👑 Enter Crown','member-guide:crown'),button('Vote in Crown','member-guide:vote')];
const keyboard=(rows)=>({inline_keyboard:rows});
export const privateGuideChoice={text:'What would you like to do? Emorva is for adults aged 18+. Choose a goal, and I’ll show your next step. Never send an age document or selfie here.',reply_markup:keyboard([[options[0],options[1]],[options[2]],[button('Continue my setup','member-guide:resume')],[{text:"💌 Anonymous requests",url:"https://t.me/EmorvaBot?start=requests"}],[url('Sign in','/sign-in/email?mode=login'),{text:'Support',url:'https://t.me/EmorvaSupport'}],[button('Stop reminders','member-guide:stop')]])};
export async function memberGuideInstalled(env){
 try{return !!env.DB&&!!await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='staged_telegram_member_guides'").bind().first()}catch{return false}
}
export function memberGuideMenu(markup){return keyboard([...markup.inline_keyboard,[button('Guide me step by step','member-guide:choose')],[button('Continue my setup','member-guide:resume')]])}
async function ownMember(env,sender){
 // Only a legitimately linked Telegram user may have their existing status
 // read. No names, documents, profile text, phone or email are collected.
 return env.DB.prepare(`SELECT m.id,m.status,m.adult_assurance_status,p.age_years,p.gender,
 (p.public_name IS NOT NULL AND length(trim(p.public_name))>=2 AND p.city IS NOT NULL AND length(trim(p.city))>=2) profile_ready,
 EXISTS(SELECT 1 FROM member_intents i WHERE i.member_id=m.id AND i.enabled=1) intents_ready
 FROM members m LEFT JOIN member_profiles p ON p.member_id=m.id WHERE m.telegram_user_id=?`).bind(sender).first();
}
async function ownCrown(env,member){
 const round=crownScheduleEnv(env,'CROWN_SCHEDULED_ROUND_ID');
 if(!round||!env.CROWN_BUILD_WAVE_DB)return null;
 try{return await env.CROWN_BUILD_WAVE_DB.prepare(`SELECT e.approved_ms,e.withdrawn_ms FROM crown_entries e JOIN crown_rounds r ON r.id=e.round_id
 WHERE e.member_id=? AND e.round_id=? AND r.enabled=1 AND r.opens_ms<=? AND r.closes_ms>?`).bind(member,round,Date.now(),Date.now()).first()}catch{return null}
}
async function nextStep(env,m,goal){
 const g=goals[goal];
 if(goal==='vote')return {text:'Choose a contestant and vote count, enter your receipt email, confirm 18+ and accept the rules. Pay through Paystack. No account or ID upload needed.',path:g.path,label:'View contestants',terminal:true};
 if(!m)return {text:'1. Create an account or sign in on Emorva. If you already registered, use that same account. Link Telegram in Account settings if you want personalized follow-up.',path:g.join,label:'Create account / Sign in'};
 if(!['active','pending'].includes(m.status)||m.adult_assurance_status==='failed'||(m.age_years!=null&&m.age_years<18))return {text:'This account cannot continue this step here. Open Emorva for your account status or contact support.',path:'/app?view=profile',label:'My account',terminal:true};
 if(goal==='crown'&&m.gender&&m.gender!=='female')return {text:'Crown entry is free for eligible women aged 18+. You can join matchmaking or support published contestants instead.',path:'/crown#leaderboard',label:'View contestants',terminal:true};
 if(!m.age_years||m.age_years>99||(goal==='match'&&(!m.profile_ready||!m.gender||!m.intents_ready)))return {text:goal==='match'?'Next: save your name, age, location, gender and interests on Emorva. Your profile stays private until you choose to publish.':goal==='crown'?'Next: open Crown, confirm your age and complete the entry details.':'Open Crown.',path:g.path,label:'Continue setup'};
 const awaiting=m.adult_assurance_status==='unverified'&&await env.DB.prepare("SELECT 1 FROM manual_age_reviews WHERE member_id=? AND state='pending' AND submitted>? LIMIT 1").bind(m.id,Date.now()-604800000).first().catch(()=>null);
 if(awaiting||m.adult_assurance_status==='pending')return {text:'Your private age review is awaiting a decision. Check its status on Emorva. Do not send documents here.',path:g.path,label:'Check my status',awaiting:true};
 if(m.adult_assurance_status!=='passed'||m.status!=='active')return {text:'Next: complete your private age check on Emorva. Use its secure form; never send an ID or selfie in Telegram.',path:g.path,label:'Continue privately'};
 if(goal==='crown'){
  const entry=await ownCrown(env,m.id);
  if(entry?.withdrawn_ms!=null)return {text:'Your entry is closed. You can view contestants or matchmaking instead.',path:'/crown#leaderboard',label:'View contestants',terminal:true};
  if(entry?.approved_ms!=null)return {text:'Your Crown entry is published. Open Emorva to view and share it.',path:g.path,label:'My Crown entry',terminal:true};
  if(entry)return {text:'Your Crown entry is submitted. Check its publication status on Emorva.',path:g.path,label:'Check my entry',awaiting:true};
  return {text:'Next: add one portrait and approve its public use in the Crown form. Submit your free entry for review.',path:g.path,label:'Enter Crown free'};
 }
 return {text:'Your basic profile and adult check are ready. Open Emorva to discover eligible connections. You decide whether to connect or publish your profile.',path:'/app?view=discover',label:'Discover connections',terminal:true};
}
async function row(env,sender){return env.DB.prepare('SELECT member_id,goal,opted_ms,due_ms,claimed_ms FROM staged_telegram_member_guides WHERE chat_id=?').bind(sender).first()}
async function select(env,sender,m,goal,now){
 // Changing goals cancels any previous unsent reminder, but never resets a
 // recent send or claim to create a second reminder within its cooldown.
 // A relinked member can cancel stale requests from their own previous chat;
 // the previous claim remains available for the cross-chat cooldown check.
 if(m?.id)await env.DB.prepare('UPDATE staged_telegram_member_guides SET due_ms=NULL,opted_ms=NULL WHERE member_id=? AND chat_id<>? AND claimed_ms IS NULL').bind(m.id,sender).run();
 await env.DB.prepare(`INSERT INTO staged_telegram_member_guides(chat_id,member_id,goal,updated_ms) VALUES(?,?,?,?)
 ON CONFLICT(chat_id) DO UPDATE SET member_id=excluded.member_id,goal=excluded.goal,due_ms=NULL,opted_ms=NULL,updated_ms=excluded.updated_ms
 WHERE goal<>excluded.goal OR member_id IS NOT excluded.member_id`).bind(sender,m?.id??null,goal,now).run();
}
async function show(env,sender,m,goal,now=Date.now()){
 const s=await nextStep(env,m,goal),r=await row(env,sender);
 const title=goals[goal].label+(goal==='match'?' · adults 18+':goal==='crown'?' · eligible women 18+':' · adults 18+');
 if((s.terminal||s.awaiting)&&r?.due_ms!=null&&r.claimed_ms==null)await env.DB.prepare('UPDATE staged_telegram_member_guides SET due_ms=NULL,opted_ms=NULL WHERE chat_id=? AND claimed_ms IS NULL').bind(sender).run();
 const rows=[[url(s.label,s.path)]];
 if(!s.terminal&&!s.awaiting&&(r?.due_ms!=null&&r.claimed_ms==null||now+day<memberGuideReminderDeadline))rows.push([button(r?.due_ms!=null&&r.claimed_ms==null?'Cancel reminder':'Remind me once in 24 hours',r?.due_ms!=null&&r.claimed_ms==null?'member-guide:stop':'member-guide:remind')]);
 rows.push([button('Check next step','member-guide:resume'),button('Change goal','member-guide:choose')]);
 rows.push([{text:'Support',url:'https://t.me/EmorvaSupport'}]);
 return {text:title+'\n\n'+s.text,reply_markup:keyboard(rows)};
}
export async function memberGuideAction(env,message,action,{now=Date.now(),eventKey=null}={}){
 if(!allowed(message)||!await memberGuideInstalled(env))return null;
 const sender=String(message.from.id);
 if(eventKey!==null&&(Object.hasOwn(goals,action)||action==='remind'||action==='stop')){
  if(!/^[cm]:[A-Za-z0-9_-]{1,128}$/.test(eventKey))return null;
  const claimed=await env.DB.prepare('INSERT INTO staged_telegram_member_guide_actions(chat_id,action_id,observed_ms) VALUES(?,?,?) ON CONFLICT DO NOTHING').bind(sender,eventKey,now).run();
  if(claimed.meta?.changes!==1)return null;
  await env.DB.prepare('DELETE FROM staged_telegram_member_guide_actions WHERE observed_ms<?').bind(now-14*day).run().catch(()=>null);
 }
 if(action==='stop'){
  await env.DB.prepare('UPDATE staged_telegram_member_guides SET due_ms=NULL,opted_ms=NULL,updated_ms=? WHERE chat_id=?').bind(now,sender).run();
  return {text:'Reminders are off. You can still ask for guidance whenever you want.',reply_markup:keyboard([[button('Guide me','member-guide:choose')]])};
 }
 if(action==='choose')return privateGuideChoice;
 const m=await ownMember(env,sender),r=await row(env,sender);
 if(Object.hasOwn(goals,action)){
  await select(env,sender,m,action,now);return show(env,sender,m,action,now);
 }
 if(!r)return privateGuideChoice;
 if(r.member_id!==(m?.id??null)){
  await select(env,sender,m,r.goal,now);return show(env,sender,m,r.goal,now);
 }
 if(action==='remind'){
  if(now+day>=memberGuideReminderDeadline)return {text:'Scheduled reminders are unavailable now. You can still ask me for your next step whenever you like.',reply_markup:keyboard([[button('Continue setup','member-guide:resume')]])};
  const s=await nextStep(env,m,r.goal);
  if(s.terminal||s.awaiting)return show(env,sender,m,r.goal,now);
  if(r.claimed_ms!=null&&now-r.claimed_ms<day)return {text:'A reminder was already sent or attempted recently. You can ask again tomorrow.',reply_markup:keyboard([[button('Continue setup','member-guide:resume'),button('Stop reminders','member-guide:stop')]])};
  const chosen=await env.DB.prepare(`UPDATE staged_telegram_member_guides SET due_ms=?,opted_ms=?,claimed_ms=NULL,delivered_ms=NULL,updated_ms=?
    WHERE chat_id=? AND (due_ms IS NULL OR claimed_ms IS NOT NULL) AND (claimed_ms IS NULL OR claimed_ms<=?)
    AND NOT EXISTS(SELECT 1 FROM staged_telegram_member_guides other WHERE other.chat_id<>? AND other.member_id IS NOT NULL AND other.member_id=? AND (other.claimed_ms>? OR (other.due_ms IS NOT NULL AND other.claimed_ms IS NULL)))`).bind(now+day,now,now,sender,now-day,sender,m?.id??null,now-day).run();
  if(chosen.meta?.changes!==1&&!(r.due_ms!=null&&r.claimed_ms==null))return {text:'A reminder has already been requested recently. You can ask for guidance now.',reply_markup:keyboard([[button('Continue setup','member-guide:resume'),button('Stop reminders','member-guide:stop')]])};
  return {text:'I’ll send one reminder in about 24 hours if you still need to continue. Use /stop any time to cancel.',reply_markup:keyboard([[button('Continue setup','member-guide:resume'),button('Stop reminders','member-guide:stop')]])};
 }
 return action==='resume'?show(env,sender,m,r.goal,now):null;
}
export async function memberGuideReminderStatus(env,now=Date.now()){
 if(!await memberGuideInstalled(env))return null;
 // State of latest request per chat; never expose IDs or goals to operator.
 return env.DB.prepare(`SELECT count(*) FILTER (WHERE due_ms>=? AND claimed_ms IS NULL) pending,
  count(*) FILTER (WHERE claimed_ms IS NOT NULL) attempted,
  count(*) FILTER (WHERE delivered_ms IS NOT NULL) delivered,
  count(*) FILTER (WHERE claimed_ms IS NOT NULL AND delivered_ms IS NULL) unconfirmed
  FROM staged_telegram_member_guides`).bind(now-day).first();
}
export async function flushMemberGuideReminders(env,{now=Date.now(),transport=fetch}={}){
 const summary={attempted:0,delivered:0};
 if(now>=memberGuideReminderDeadline||!env.TELEGRAM_BOT_TOKEN||!await memberGuideInstalled(env))return summary;
 // No externally supplied recipients, goals or text. Expire unsent requests
 // after 48h, and claim before transport; never replay an uncertain send.
 await env.DB.prepare('UPDATE staged_telegram_member_guides SET due_ms=NULL,opted_ms=NULL WHERE due_ms<? AND claimed_ms IS NULL').bind(now-day).run();
 const {results}=await env.DB.prepare(`SELECT chat_id,member_id,goal,due_ms FROM staged_telegram_member_guides
 WHERE due_ms BETWEEN ? AND ? AND claimed_ms IS NULL ORDER BY due_ms LIMIT 10`).bind(now-day,now).all();
 for(const r of results){
  if(!/^[1-9][0-9]{0,15}$/.test(r.chat_id)||!Object.hasOwn(goals,r.goal))continue;
  const m=await ownMember(env,r.chat_id);
  const s=await nextStep(env,m,r.goal);
  if(r.member_id!==(m?.id??null)||s.terminal||s.awaiting){await env.DB.prepare('UPDATE staged_telegram_member_guides SET due_ms=NULL,opted_ms=NULL WHERE chat_id=? AND due_ms=? AND claimed_ms IS NULL').bind(r.chat_id,r.due_ms).run();continue}
  const claim=await env.DB.prepare(`UPDATE staged_telegram_member_guides SET claimed_ms=? WHERE chat_id=? AND due_ms=? AND goal=? AND claimed_ms IS NULL AND member_id IS ?`).bind(now,r.chat_id,r.due_ms,r.goal,r.member_id).run();
  if(claim.meta?.changes!==1)continue;
  // Re-read consent immediately before sending to respect a concurrent stop.
  const current=await row(env,r.chat_id);if(current?.due_ms!==r.due_ms||current.claimed_ms!==now||current.goal!==r.goal||current.member_id!==r.member_id)continue;
  summary.attempted++;
  try{
   const response=await transport('https://api.telegram.org/bot'+env.TELEGRAM_BOT_TOKEN+'/sendMessage',{method:'POST',headers:{'content-type':'application/json'},signal:AbortSignal.timeout(4000),body:JSON.stringify({chat_id:Number(r.chat_id),text:'💜 Here’s the one Emorva reminder you requested. Continue when you’re ready. Nothing else will be sent unless you request another reminder.',protect_content:true,disable_web_page_preview:true,reply_markup:keyboard([[button('Continue my setup','member-guide:resume'),button('Stop reminders','member-guide:stop')]])})});
   const v=await response.json().catch(()=>null);
   if(response.ok&&v?.ok===true&&v.result?.chat?.type==='private'&&String(v.result.chat.id)===r.chat_id&&Number.isSafeInteger(v.result.message_id)){
    await env.DB.prepare('UPDATE staged_telegram_member_guides SET delivered_ms=? WHERE chat_id=? AND claimed_ms=?').bind(now,r.chat_id,now).run();summary.delivered++;
   }
  }catch{/* Attempt is claimed and not replayed. No identifiers logged. */}
 }
 return summary;
}
