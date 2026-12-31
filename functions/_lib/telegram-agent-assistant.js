import {agentReleaseEnv} from './agent-release-config.js';
import {agentOnboardingStatus,onboardingAliasPattern} from './agent-onboarding-links.js';
import {recruitAgentEligibleSql,validRecruitmentSlug} from './agent-recruitment-links.js';
import {agentSignupProvenanceEnabled} from './agent-onboarding.js';
import {privateBotSender} from './telegram-album.js';
import {welcomeTelegram,isJoined} from './telegram-channel-welcome.js';
const origin='https://emorva.afrinethub.com.ng';
const HOUR=3600000,DAY=24*HOUR,checkinDeadline=1799362800000;
const table='staged_telegram_agent_assistant';
export const agentAssistantEnabled=env=>!!env?.DB&&!!env.TELEGRAM_BOT_TOKEN&&!!env.TELEGRAM_WEBHOOK_SECRET&&env.WEBSITE_AGENT_WORKSPACE_ENABLED==='true'&&agentReleaseEnv(env,'EMORVA_TELEGRAM_AGENT_ASSISTANT_SCHEMA')==='ready'&&agentReleaseEnv(env,'EMORVA_TELEGRAM_AGENT_ASSISTANT')==='approved';
const validChatId=id=>Number.isSafeInteger(id)&&id<0;
const isAdmin=(member,userId)=>member?.user?.id===userId&&(member.status==='creator'||member.status==='administrator');
const reserved=chat=>['emorva','emorvacrown','emorvabot'].includes(String(chat?.username||'').toLowerCase());
const commandPattern=/^\/agent(?:@EmorvaBot)?(?:\s+(.*))?$/i;
const sql=(env,query,...args)=>env.DB.prepare(query).bind(...args);
const state=(env,id)=>sql(env,`SELECT * FROM ${table} WHERE agent_id=?`,id).first();
const exactAgent=async(env,user)=>{
 const row=await sql(env,`SELECT m.id,m.telegram_user_id AS telegram_id FROM members m JOIN referral_credit_agents a ON a.agent_id=m.id JOIN staged_agent_applications p ON p.member_id=m.id WHERE m.telegram_user_id=? AND ${recruitAgentEligibleSql(env)} LIMIT 2`,String(user)).all();
 return row.results.length===1?row.results[0]:null;
};
export function invitationLinks(status){
 const base=validRecruitmentSlug(status?.recruitmentSlug)?origin+'/'+status.recruitmentSlug:status?.state==='ready'&&onboardingAliasPattern.test(status.alias)?origin+'/a/'+status.alias:null;
 return base?{match:base,crown:base+'/crown'}:null;
}
export async function eligible(env,user){const agent=await exactAgent(env,user);if(!agent)return null;const links=invitationLinks(await agentOnboardingStatus(env,agent.id));return links?{...agent,links}:null;}
export async function historicalAgentInviteEligible(env,memberId,chatId){
 if(!agentAssistantEnabled(env))return false;
 return (await eligible(env,chatId))?.id===memberId;
}
function apiFor(env,transport){return (method,body)=>welcomeTelegram(env,method,body,transport);}
export async function verifyChat(env,agent,id,api,expectedType=null){
 if(!validChatId(id))return null;
 const me=await api('getMe'),chat=await api('getChat',{chat_id:id});
 if(me?.is_bot!==true||String(me.username).toLowerCase()!=='emorvabot'||!Number.isSafeInteger(me.id)||chat?.id!==id||!['group','supergroup','channel'].includes(chat.type)||reserved(chat)||(expectedType!==null&&((expectedType==='channel')!==(chat.type==='channel'))))return null;
 const official=await sql(env,"SELECT chat_id FROM staged_telegram_channel_welcome WHERE key='main'").first();
 if(official?.chat_id===String(id))return null;
 const bot=await api('getChatMember',{chat_id:id,user_id:me.id});
 if(!isAdmin(bot,me.id)||chat.type==='channel'&&bot.can_post_messages!==true&&bot.status!=='creator')return null;
 const admin=await api('getChatMember',{chat_id:id,user_id:Number(agent.telegram_id)});
 if(!isAdmin(admin,Number(agent.telegram_id))||chat.type==='channel'&&admin.status!=='creator'&&admin.can_post_messages!==true)return null;
 return chat;
}
const agentMenu={keyboard:[[{text:'/agent links'},{text:'/agent setup'}],[{text:'/agent preview'},{text:'/agent status'}],[{text:'/agent post'},{text:'/agent enable 15'}],[{text:'/agent checkin'}],[{text:'/agent stop'},{text:'/agent disconnect'}]],resize_keyboard:true,one_time_keyboard:true};
const menuHelp='Agent assistant\n\n/agent links — your two existing invitation links\n/agent setup — connect your own Telegram group or channel\n/agent preview — see your configured message\n/agent post — publish that message once\n/agent status — signups, deliveries and automation status\n/agent checkin — optionally request one private setup reminder in 24h\n/agent template both|match|crown — choose what to promote\n/agent intro Your short greeting — personalize (no links)\n/agent enable 15|30 — new-member welcomes (6h or 24h minimum gap)\n/agent stop — pause automation and cancel check-in\n/agent disconnect — remove the chat and cancel check-in\n\nStart with /agent setup. Nothing posts automatically until you enable it.';
function content(config,links){
 const rows=[];let message=config.intro?config.intro+'\n\n':'';
 if(config.template!=='crown'){message+='💜 Looking to meet someone? Join Emorva matchmaking. Create your account, confirm your email and complete your basic details.\n';rows.push([{text:'Join matchmaking',url:links.match}]);}
 if(config.template!=='match'){message+='👑 Ladies aged 18+: enter Emorva Crown for free. Add your portrait and complete the private age verification.\n';rows.push([{text:'Enter Crown free',url:links.crown}]);}
 message+='\n18+ only. Age documents stay private on Emorva; never send them in a group.';
 return {text:message,reply_markup:{inline_keyboard:rows},disable_web_page_preview:true};
}
const sender=(api,id,text,reply_markup)=>api('sendMessage',{chat_id:Number(id),text,reply_markup,disable_web_page_preview:true});
async function privateStatus(env,agent,config){
 const delivered=await sql(env,'SELECT count(*) AS attempts, count(confirmed_ms) AS delivered FROM staged_telegram_agent_delivery WHERE agent_id=?',agent.id).first();
 let proof='Verified link-attributed signup totals are unavailable.';
 if(agentSignupProvenanceEnabled(env)){
  const row=await sql(env,`SELECT count(*) AS signups,coalesce(sum(CASE WHEN m.status='active' AND m.adult_assurance_status='passed' THEN 1 ELSE 0 END),0) AS verified FROM agent_signup_provenance p JOIN members m ON m.id=p.member_id WHERE p.agent_id=? AND p.source='verified_email_signup' AND p.consent_version=1`,agent.id).first();
  proof=`Proven signup-link registrations: ${row.signups}\nActive and age verified: ${row.verified}\nThese count all confirmed agent-link signups, not Telegram-only conversions.`;
 }
 return `Chat: ${config?.chat_id?'connected':'not connected'}\nAutomatic welcomes: ${config?.enabled===1?'enabled ('+config.cadence+' new joins / '+config.cooldown_ms/HOUR+'h minimum gap)':'off'}\nConfirmed bot deliveries: ${delivered.delivered}\nUnconfirmed attempts: ${delivered.attempts-delivered.delivered}\n${proof}`;
}
async function deliver(env,agent,config,kind,now,api){
 // Verify authority and current eligibility before every external send.
 if(!config?.chat_id||config.owner_telegram_id!==agent.telegram_id)return 'unavailable';
 const chat=await verifyChat(env,agent,Number(config.chat_id),api).catch(()=>null);
 if(!chat){await sql(env,`UPDATE ${table} SET enabled=0,revision=revision+1 WHERE agent_id=? AND revision=?`,agent.id,config.revision).run();return 'permission';}
 const fresh=await eligible(env,agent.telegram_id);
 if(fresh?.id!==agent.id)return 'unavailable';
 const threshold=kind==='welcome'?` AND enabled=1 AND (SELECT count(*) FROM staged_telegram_agent_joins j WHERE j.agent_id=${table}.agent_id AND j.chat_id=${table}.chat_id AND j.seq>${table}.last_seq)>=cadence`:'';
 // Claim + delivery audit insert atomically. No blind retry even if the provider times out.
 const results=await env.DB.batch([
  sql(env,`UPDATE ${table} SET last_attempt_ms=?1,last_seq=coalesce((SELECT max(seq) FROM staged_telegram_agent_joins WHERE agent_id=?2 AND chat_id=?3),last_seq) WHERE agent_id=?2 AND chat_id=?3 AND revision=?4 AND owner_telegram_id=?5 AND last_attempt_ms<=?1-cooldown_ms${threshold}`,now,agent.id,config.chat_id,config.revision,agent.telegram_id),
  sql(env,'INSERT INTO staged_telegram_agent_delivery(agent_id,attempted_ms,kind) SELECT ?,?,? WHERE changes()=1',agent.id,now,kind)
 ]);
 if(results[1]?.meta?.changes!==1)return 'cooldown';
 // If disconnected/revoked after claim, fail closed; no replay of the claim.
 const current=await state(env,agent.id);if(current?.revision!==config.revision||current.chat_id!==config.chat_id||(kind==='welcome'&&current.enabled!==1))return 'unconfirmed';
 try{
  const result=await api('sendMessage',{...content(current,fresh.links),chat_id:chat.id,disable_notification:true});
  if(result?.chat?.id!==chat.id||!Number.isSafeInteger(result.message_id)||result.message_id<=0)return 'unconfirmed';
  await sql(env,'UPDATE staged_telegram_agent_delivery SET confirmed_ms=?,message_id=? WHERE agent_id=? AND attempted_ms=? AND confirmed_ms IS NULL',now,result.message_id,agent.id,now).run();
  return 'posted';
 }catch{return 'unconfirmed';}
}
export async function handleAgentAssistantMessage(env,message,{now=Date.now(),transport=(u,o)=>globalThis.fetch(u,o)}={}){
 if(!agentAssistantEnabled(env))return false;
 const raw=typeof message?.text==='string'?message.text.trim():'',match=commandPattern.exec(raw),start=/^\/start(?:@EmorvaBot)?\s+agent$/i.test(raw),shared=message?.chat_shared;
 if(!match&&!start&&!shared)return false;
 const user=privateBotSender(message);if(!user||message.forward_origin||message.forward_date||message.via_bot||message.sender_chat)return true;
 const api=apiFor(env,transport),reply=(text,markup)=>sender(api,user,text,markup);
 const command=(match?.[1]||'').trim(),verb=command.split(/\s+/)[0].toLowerCase(),arg=command.slice(verb.length).trim();
 const agent=await eligible(env,user);
 if(!agent){
  // The linked owner may still stop their prior automation if eligibility changed.
  if(['stop','disconnect'].includes(verb)){await cancelCheckin(env,user,now);await sql(env,`UPDATE ${table} SET enabled=0,chat_id=CASE WHEN ?='disconnect' THEN NULL ELSE chat_id END,pending_request=NULL,revision=revision+1 WHERE owner_telegram_id=?`,verb,user).run();}
  await reply('Link Telegram from your Emorva account and make sure your agent application is approved and both invitation links are available. Then return here and use /agent.',{inline_keyboard:[[{text:'Open Emorva account',url:origin+'/app'}]]});return true;
 }
 const mutation=!!shared||['setup','post','stop','disconnect','enable','template','intro','checkin'].includes(verb);
 if(mutation){
  // Telegram may redeliver updates. A stale enable or manual post must not be replayed.
  if(!Number.isSafeInteger(message.date)||message.date*1000<now-10*60000||message.date*1000>now+60000)return true;
  const digest=await digestValue(env.TELEGRAM_WEBHOOK_SECRET,'agent-command-v1:'+user+':'+message.message_id);
  const claimed=await sql(env,'INSERT INTO staged_telegram_agent_commands(agent_id,digest,observed_ms) VALUES(?,?,?) ON CONFLICT DO NOTHING',agent.id,digest,now).run();
  if(claimed.meta?.changes!==1)return true;
  await sql(env,'DELETE FROM staged_telegram_agent_commands WHERE agent_id=? AND observed_ms<?',agent.id,now-7*24*HOUR).run().catch(()=>null);
 }
 if(['stop','disconnect'].includes(verb))await cancelCheckin(env,user,now);
 let config=await state(env,agent.id);
 if(config&&config.owner_telegram_id!==user){
  if(config.chat_id){await reply('The connected chat belongs to a previously linked Telegram identity. Contact support to revoke that setup securely. Nothing was posted.');return true;}
  await sql(env,`UPDATE ${table} SET owner_telegram_id=?,pending_request=NULL,request_expires_ms=NULL,revision=revision+1 WHERE agent_id=? AND chat_id IS NULL AND revision=?`,user,agent.id,config.revision).run();config=await state(env,agent.id);
 }
 if(shared){
  if(!config||config.chat_id||!Number.isSafeInteger(shared.request_id)||!config.pending_request||now>config.request_expires_ms||![config.pending_request,config.pending_request+1].includes(shared.request_id)||!validChatId(shared.chat_id)){await reply('Start a fresh /agent setup to select your chat.');return true;}
  const chat=await verifyChat(env,agent,shared.chat_id,api,shared.request_id===config.pending_request+1?'channel':'group').catch(()=>null);
  if(!chat){await reply('I could not verify that both you and @EmorvaBot are administrators with posting access. Add the bot as admin, open /agent setup and try again.',{remove_keyboard:true});return true;}
  const changed=await sql(env,`UPDATE ${table} SET chat_id=?,pending_request=NULL,request_expires_ms=NULL,enabled=0,revision=revision+1 WHERE agent_id=? AND chat_id IS NULL AND pending_request=? AND revision=? AND NOT EXISTS(SELECT 1 FROM ${table} WHERE chat_id=?)`,String(chat.id),agent.id,config.pending_request,config.revision,String(chat.id)).run();
  if(changed.meta?.changes===1)await cancelCheckin(env,user,now);
  await reply(changed.meta?.changes===1?'Chat connected. Automation is OFF. Use /agent preview to see your message, /agent post to send once, or /agent enable 15 to opt in to new-member welcomes.':'This chat is already connected or your selection expired. Nothing was posted.',{remove_keyboard:true});return true;
 }
 if(verb==='checkin'){
  if(arg)return true;
  await reply(await requestCheckin(env,agent,config,now));return true;
 }
 if(verb==='links'){await reply('Your existing invitation links:',{inline_keyboard:[[{text:'Member invitation',url:agent.links.match}],[{text:'Crown invitation',url:agent.links.crown}]]});return true;}
 if(verb==='setup'){
  if(config?.chat_id){await reply('You already have a connected chat. Use /agent disconnect before selecting another one.');return true;}
  const nonce=(crypto.getRandomValues(new Uint32Array(1))[0]%2147483645)+1;
  await sql(env,`INSERT INTO ${table}(agent_id,owner_telegram_id,pending_request,request_expires_ms) VALUES(?,?,?,?) ON CONFLICT(agent_id) DO UPDATE SET pending_request=excluded.pending_request,request_expires_ms=excluded.request_expires_ms,revision=revision+1 WHERE chat_id IS NULL AND owner_telegram_id=excluded.owner_telegram_id`,agent.id,user,nonce,now+15*60000).run();
  await reply('1. Add @EmorvaBot to your own group or channel and make it an admin with posting permission.\n2. Choose that same chat below.\n3. Preview your message and decide if you want to publish or enable welcomes.',{keyboard:[[{text:'Choose my group',request_chat:{request_id:nonce,chat_is_channel:false,bot_is_member:true}}],[{text:'Choose my channel',request_chat:{request_id:nonce+1,chat_is_channel:true,bot_is_member:true}}]],resize_keyboard:true,one_time_keyboard:true});return true;
 }
 if(verb==='status'){await reply(await privateStatus(env,agent,config));return true;}
 if(!verb){const available=await checkinInstalled(env);await reply(available?menuHelp:menuHelp.replace('/agent checkin — optionally request one private setup reminder in 24h\n',''),available?agentMenu:{...agentMenu,keyboard:agentMenu.keyboard.filter(row=>row[0]?.text!=='/agent checkin')});return true;}
 if(!config?.chat_id&&['stop','disconnect'].includes(verb)){
  if(config)await sql(env,`UPDATE ${table} SET enabled=0,pending_request=NULL,request_expires_ms=NULL,revision=revision+1 WHERE agent_id=? AND revision=?`,agent.id,config.revision).run();await reply('No chat is connected. Pending setup cancelled.',{remove_keyboard:true});return true;
 }
 if(!config?.chat_id){await reply('Use /agent setup to connect your chat first.');return true;}
 if(verb==='preview'){await api('sendMessage',{...content(config,agent.links),chat_id:Number(user)});return true;}
 if(verb==='post'){
  const result=await deliver(env,agent,config,'manual',now,api);
  await reply(({posted:'Message posted to your connected chat.',cooldown:'A recent attempt is already recorded. Wait for the configured cooldown.',permission:'Posting permission could not be verified; automation has been paused.',unconfirmed:'Delivery could not be confirmed. Check the chat; no automatic retry.',unavailable:'Agent link or chat is no longer available.'})[result]);return true;
 }
 if(verb==='stop'||verb==='disconnect'){
  await sql(env,`UPDATE ${table} SET enabled=0,chat_id=CASE WHEN ?='disconnect' THEN NULL ELSE chat_id END,pending_request=NULL,revision=revision+1 WHERE agent_id=? AND revision=?`,verb,agent.id,config.revision).run();await reply(verb==='disconnect'?'Chat disconnected. No future posts will be sent.':'Automatic welcomes are off.');return true;
 }
 if(verb==='enable'&&['15','30'].includes(arg)){
  const chat=await verifyChat(env,agent,Number(config.chat_id),api).catch(()=>null);if(!chat){await reply('Could not verify both administrators and posting rights. Nothing changed.');return true;}
  const n=Number(arg),cooldown=n===15?6*HOUR:24*HOUR;
  const enabled=await sql(env,`UPDATE ${table} SET enabled=1,cadence=?,cooldown_ms=?,activated_ms=?,last_seq=coalesce((SELECT max(seq) FROM staged_telegram_agent_joins WHERE agent_id=? AND chat_id=?),last_seq),revision=revision+1 WHERE agent_id=? AND revision=?`,n,cooldown,now,agent.id,config.chat_id,agent.id,config.revision).run();
  await reply(enabled.meta?.changes===1?`Enabled welcomes after ${n} distinct new joins, no more than once every ${cooldown/HOUR} hours. Use /agent stop anytime.`:'Settings changed elsewhere; use /agent status.');return true;
 }
 if(verb==='template'&&['both','match','crown'].includes(arg)){
  await sql(env,`UPDATE ${table} SET template=?,enabled=0,revision=revision+1 WHERE agent_id=? AND revision=?`,arg,agent.id,config.revision).run();await reply('Template saved. Automation paused; preview and re-enable when ready.');return true;
 }
 if(verb==='intro'&&arg.length<=160&&!/[<>@\x00-\x1f\x7f]|https?:|www\.|t\.me|\.[a-z]{2,}\b/i.test(arg)){
  await sql(env,`UPDATE ${table} SET intro=?,enabled=0,revision=revision+1 WHERE agent_id=? AND revision=?`,arg,agent.id,config.revision).run();await reply('Greeting saved. Automation paused; preview and re-enable when ready.');return true;
 }
 const available=await checkinInstalled(env);await reply(available?menuHelp:menuHelp.replace('/agent checkin — optionally request one private setup reminder in 24h\n',''),available?agentMenu:{...agentMenu,keyboard:agentMenu.keyboard.filter(row=>row[0]?.text!=='/agent checkin')});return true;
}
const encoder=new TextEncoder();
async function digestValue(secret,value){const key=await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,encoder.encode(value))),x=>x.toString(16).padStart(2,'0')).join('');}
const joinDigest=(secret,chat,member)=>digestValue(secret,'agent-welcome-v1:'+chat+':'+member);
export async function handleAgentAssistantJoin(env,update,{now=Date.now(),transport=(u,o)=>globalThis.fetch(u,o)}={}){
 if(!agentAssistantEnabled(env))return false;
 const c=update?.chat_member,old=c?.old_chat_member,next=c?.new_chat_member,user=next?.user,chat=c?.chat;
 if(!chat||!validChatId(chat.id)||!['group','supergroup','channel'].includes(chat.type)||reserved(chat)||!Number.isSafeInteger(c.date)||c.date*1000>now+60000||!Number.isSafeInteger(user?.id)||user.id<=0||user.is_bot!==false||old?.user?.id!==user.id||!(['left','kicked'].includes(old.status)||old.status==='restricted'&&old.is_member===false)||!isJoined(next))return false;
 const config=await sql(env,`SELECT * FROM ${table} WHERE chat_id=? AND enabled=1`,String(chat.id)).first();
 if(!config||c.date*1000<Math.floor(config.activated_ms/1000)*1000)return false;
 const owner=await exactAgent(env,config.owner_telegram_id);
 if(owner?.id!==config.agent_id){await sql(env,`UPDATE ${table} SET enabled=0,revision=revision+1 WHERE agent_id=? AND revision=?`,config.agent_id,config.revision).run();return false;}
 const d=await joinDigest(env.TELEGRAM_WEBHOOK_SECRET,chat.id,user.id),added=await sql(env,'INSERT INTO staged_telegram_agent_joins(agent_id,chat_id,digest,observed_ms) VALUES(?,?,?,?) ON CONFLICT DO NOTHING',config.agent_id,config.chat_id,d,now).run();
 if(added.meta?.changes!==1)return false;
 const count=await sql(env,'SELECT count(*) AS n FROM staged_telegram_agent_joins WHERE agent_id=? AND chat_id=? AND seq>?',config.agent_id,config.chat_id,config.last_seq).first();
 if(count.n<config.cadence||now-config.last_attempt_ms<config.cooldown_ms)return false;
 const agent=await eligible(env,config.owner_telegram_id);
 if(agent?.id!==config.agent_id){await sql(env,`UPDATE ${table} SET enabled=0,revision=revision+1 WHERE agent_id=? AND revision=?`,config.agent_id,config.revision).run();return false;}
 const status=await deliver(env,agent,config,'welcome',now,apiFor(env,transport)).catch(()=>null);
 await sql(env,'DELETE FROM staged_telegram_agent_joins WHERE agent_id=? AND observed_ms<? AND seq<=(SELECT last_seq FROM staged_telegram_agent_assistant WHERE agent_id=?)',config.agent_id,now-90*24*HOUR,config.agent_id).run().catch(()=>null);
 return status==='posted';
}

async function checkinInstalled(env){
 try{return !!env.DB&&!!await sql(env,"SELECT name FROM sqlite_master WHERE type='table' AND name='staged_telegram_agent_checkins'").first()}catch{return false}
}
async function cancelCheckin(env,user,now){
 if(!await checkinInstalled(env))return;
 await sql(env,'UPDATE staged_telegram_agent_checkins SET cancelled_ms=? WHERE owner_telegram_id=? AND cancelled_ms IS NULL AND delivered_ms IS NULL',now,user).run();
}
async function requestCheckin(env,agent,config,now){
 if(!await checkinInstalled(env)||now+DAY>=checkinDeadline)return 'Private check-ins are not available right now. You can always return here and use /agent setup.';
 if(config?.chat_id)return 'Your chat is already connected. You can use /agent status or /agent preview anytime.';
 const result=await sql(env,`INSERT INTO staged_telegram_agent_checkins(agent_id,owner_telegram_id,consent_ms,due_ms)
 SELECT ?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM ${table} WHERE agent_id=? AND chat_id IS NOT NULL)
 ON CONFLICT(agent_id) DO UPDATE SET owner_telegram_id=excluded.owner_telegram_id,consent_ms=excluded.consent_ms,due_ms=excluded.due_ms,cancelled_ms=NULL
 WHERE claimed_ms IS NULL AND (cancelled_ms IS NOT NULL OR owner_telegram_id<>excluded.owner_telegram_id)`,agent.id,agent.telegram_id,now,now+DAY,agent.id).run();
 if(result.meta?.changes!==1){
  const row=await sql(env,'SELECT claimed_ms,cancelled_ms FROM staged_telegram_agent_checkins WHERE agent_id=?',agent.id).first();
  if(row?.claimed_ms!=null)return 'Your single setup check-in has already been sent or attempted. Use /agent setup whenever you’re ready.';
  return 'Your setup check-in is already requested. Use /agent stop to cancel it.';
 }
 return 'I’ll check in once in about 24 hours if you still haven’t connected your chat. Use /agent stop to cancel. Nothing else will be sent automatically.';
}
export async function agentCheckinStatus(env,now=Date.now()){
 if(!await checkinInstalled(env))return null;
 return sql(env,`SELECT count(*) FILTER(WHERE due_ms>=? AND cancelled_ms IS NULL AND claimed_ms IS NULL) pending,
 count(*) FILTER(WHERE claimed_ms IS NOT NULL) attempted,count(*) FILTER(WHERE delivered_ms IS NOT NULL) delivered,
 count(*) FILTER(WHERE claimed_ms IS NOT NULL AND delivered_ms IS NULL) unconfirmed,count(*) FILTER(WHERE cancelled_ms IS NOT NULL) cancelled
 FROM staged_telegram_agent_checkins`,now-DAY).first();
}
export async function flushAgentCheckins(env,{now=Date.now(),transport=fetch}={}){
 const result={attempted:0,delivered:0};
 if(!await checkinInstalled(env))return result;
 if(now>=checkinDeadline||!agentAssistantEnabled(env)){
  await sql(env,'UPDATE staged_telegram_agent_checkins SET cancelled_ms=? WHERE cancelled_ms IS NULL AND claimed_ms IS NULL',now).run();return result;
 }
 await sql(env,'UPDATE staged_telegram_agent_checkins SET cancelled_ms=? WHERE due_ms<? AND cancelled_ms IS NULL AND claimed_ms IS NULL',now,now-DAY).run();
 const {results}=await sql(env,`SELECT agent_id,owner_telegram_id,due_ms FROM staged_telegram_agent_checkins
 WHERE due_ms BETWEEN ? AND ? AND cancelled_ms IS NULL AND claimed_ms IS NULL ORDER BY due_ms LIMIT 10`,now-DAY,now).all();
 for(const row of results){
  const senderId=row.owner_telegram_id;
  const valid=/^[1-9][0-9]{0,15}$/.test(senderId)&&Number.isSafeInteger(Number(senderId));
  const agent=valid?await eligible(env,senderId):null,config=agent?.id===row.agent_id?await state(env,agent.id):null;
  if(agent?.id!==row.agent_id||config?.chat_id){await sql(env,'UPDATE staged_telegram_agent_checkins SET cancelled_ms=? WHERE agent_id=? AND due_ms=? AND cancelled_ms IS NULL AND claimed_ms IS NULL',now,row.agent_id,row.due_ms).run();continue;}
  const claim=await sql(env,`UPDATE staged_telegram_agent_checkins SET claimed_ms=? WHERE agent_id=? AND owner_telegram_id=? AND due_ms=? AND cancelled_ms IS NULL AND claimed_ms IS NULL
  AND NOT EXISTS(SELECT 1 FROM ${table} WHERE agent_id=? AND chat_id IS NOT NULL)`,now,row.agent_id,senderId,row.due_ms,row.agent_id).run();
  if(claim.meta?.changes!==1)continue;
  const fresh=await eligible(env,senderId),currentConfig=await state(env,row.agent_id);
  if(fresh?.id!==row.agent_id||currentConfig?.chat_id||!agentAssistantEnabled(env))continue;
  // Check cancellation as the last database read before the fixed send.
  const current=await sql(env,'SELECT cancelled_ms,claimed_ms FROM staged_telegram_agent_checkins WHERE agent_id=? AND owner_telegram_id=? AND due_ms=?',row.agent_id,senderId,row.due_ms).first();
  if(current?.cancelled_ms!=null||current?.claimed_ms!==now)continue;
  result.attempted++;
  try{
   const response=await transport('https://api.telegram.org/bot'+env.TELEGRAM_BOT_TOKEN+'/sendMessage',{method:'POST',headers:{'content-type':'application/json'},redirect:'manual',signal:AbortSignal.timeout(4000),body:JSON.stringify({chat_id:Number(senderId),text:'Hey! 💜 Just checking how your Emorva setup is going. If you need a hand connecting your group or channel, I’m here when you’re ready. This is the one check-in you requested.',protect_content:true,disable_web_page_preview:true,reply_markup:{inline_keyboard:[[{text:'Open my agent assistant',url:'https://t.me/EmorvaBot?start=agent'}]]}})});
   const v=await response.json().catch(()=>null);
   if(response.ok&&v?.ok===true&&v.result?.chat?.type==='private'&&String(v.result.chat.id)===senderId&&Number.isSafeInteger(v.result.message_id)&&v.result.message_id>0){
    await sql(env,'UPDATE staged_telegram_agent_checkins SET delivered_ms=? WHERE agent_id=? AND owner_telegram_id=? AND claimed_ms=?',now,row.agent_id,senderId,now).run();result.delivered++;
   }
  }catch{/* No uncertain replay and no identifier logging. */}
 }
 return result;
}

// One-off posts are armed only in the private operator queue. No message
// contents, recipient IDs or URLs can be supplied by inbound Telegram updates.
export async function flushAgentFlyer(env,transport,now=Date.now()){
 if(!agentAssistantEnabled(env)||now>=1799362800000)return;
 const row=await sql(env,`SELECT o.*,a.owner_telegram_id FROM emorva_agent_flyer_queue o
 JOIN staged_telegram_agent_assistant a ON a.agent_id=o.agent_id AND a.chat_id=o.chat_id AND a.revision=o.revision
 JOIN staged_telegram_flyer_posts p ON p.key='crown' AND p.message_id=o.source_id
 WHERE o.status='queued' AND o.expires_ms>? LIMIT 1`,now).first();
 if(!row)return;
 const api=apiFor(env,transport);
 const agent=await eligible(env,row.owner_telegram_id);
 if(agent?.id!==row.agent_id||!await verifyChat(env,agent,Number(row.chat_id),api,'group'))return;
 const claim=await sql(env,`UPDATE emorva_agent_flyer_queue SET status='sending',attempted_ms=?
 WHERE id=? AND status='queued' AND expires_ms>? AND EXISTS(SELECT 1 FROM staged_telegram_agent_assistant a
 WHERE a.agent_id=? AND a.chat_id=? AND a.revision=? AND a.owner_telegram_id=?)`,now,row.id,Date.now(),agent.id,row.chat_id,row.revision,row.owner_telegram_id).run();
 if(claim.meta?.changes!==1)return;
 const caption='💜 <b>Matchmaking just got easier for women and men aged 18+.</b>\n\n<a href="'+agent.links.match+'">Sign up here</a> and confirm your email. Add your details and interests, upload your photos or videos and link Telegram. Complete your private age check on Emorva, then turn on discovery when you’re ready to meet people.\n\n👑 <b>Emorva Crown</b>\nWomen aged 18+ can <a href="'+agent.links.crown+'">enter free here</a> for a share of ₦420,000 in cash and business benefits. At least 1,500 valid votes to qualify. Contest rules apply.';
 try{
  const sent=await api('copyMessage',{chat_id:Number(row.chat_id),from_chat_id:'@Emorva',message_id:row.source_id,caption,parse_mode:'HTML',reply_markup:{inline_keyboard:[[{text:'Sign up for matchmaking',url:agent.links.match}],[{text:'Enter Crown free',url:agent.links.crown}]]}});
  if(Number.isSafeInteger(sent?.message_id)&&sent.message_id>0)
   await sql(env,"UPDATE emorva_agent_flyer_queue SET status='sent',message_id=?,match_url=?,crown_url=? WHERE id=? AND status='sending'",sent.message_id,agent.links.match,agent.links.crown,row.id).run();
 }catch(e){
  await sql(env,"UPDATE emorva_agent_flyer_queue SET status=? WHERE id=? AND status='sending'",e.providerStatus===400?'rejected':'unconfirmed',row.id).run();
 }
}

export async function checkAgentFlyer(env){
 const row=await sql(env,`SELECT o.*,a.owner_telegram_id FROM emorva_agent_flyer_queue o JOIN staged_telegram_agent_assistant a ON a.agent_id=o.agent_id AND a.chat_id=o.chat_id
 WHERE o.id='fyl-connect-dec29' AND o.status='sent'`).first();
 if(!row||!agentAssistantEnabled(env))return;
 const api=apiFor(env,fetch),agent=await eligible(env,row.owner_telegram_id);
 if(agent?.id!==row.agent_id||agent.links.match!==row.match_url||agent.links.crown!==row.crown_url)return;
 const chat=await verifyChat(env,agent,Number(row.chat_id),api,'group');
 if(!chat)return;
 const claim=await sql(env,"INSERT OR IGNORE INTO agent_flyer_checks(id,title,username,kind,forum,stage,checked_ms) VALUES(?,?,?,?,?,'identified',?)",row.id,chat.title||'',chat.username||null,chat.type,Number(!!chat.is_forum),Date.now()).run();
 if(!claim.meta.changes||!/(fyl|fly)[\s_-]*connect/i.test(chat.title))return;
 const caption='💜 <b>Matchmaking just got easier</b>\n\nWomen and men aged 18+ can <a href="'+agent.links.match+'">sign up here</a>. Confirm your email, add your age, location and interests, then submit your private age check. Link Telegram, add your photos and turn on discovery once approved.\n\n👑 <b>Emorva Crown</b>\nWomen aged 18+ can <a href="'+agent.links.crown+'">enter free here</a> for a share of ₦420,000 in cash and business benefits. Minimum 1,500 valid votes to qualify. Contest rules apply.';
 try{
  const result=await api('editMessageCaption',{chat_id:chat.id,message_id:row.message_id,caption,parse_mode:'HTML',reply_markup:{inline_keyboard:[[{text:'Sign up for matchmaking',url:agent.links.match}],[{text:'Enter Crown free',url:agent.links.crown}]]}});
  if(result.chat?.id===chat.id&&result.message_id===row.message_id&&result.photo?.length)
   await sql(env,"UPDATE agent_flyer_checks SET stage='verified',message_id=?,thread=? WHERE id=?",result.message_id,result.message_thread_id??null,row.id).run();
 }catch(e){await sql(env,"UPDATE agent_flyer_checks SET stage=? WHERE id=?","edit-"+(e.providerStatus||'unknown'),row.id).run()}
}
