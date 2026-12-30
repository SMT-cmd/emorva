import {recordHistoricalGuideStop} from "../../_lib/telegram-historical-guide-invite.js";
import {flushAgentFlyer,handleAgentAssistantMessage,handleAgentAssistantJoin} from "../../_lib/telegram-agent-assistant.js";
import {guide} from "../../_lib/telegram-guide.js";
import {memberGuideAction,memberGuideInstalled,memberGuideMenu,privateGuideChoice} from "../../_lib/telegram-member-guide.js";
import {connectAlerts,dispatch} from "../../_lib/age-alerts.js";
import {handleChannelJoin} from "../../_lib/telegram-channel-welcome.js";
import {telegramCommunityInvite} from "../../_lib/telegram-community.js";
import {ApiError,boundedBody} from "../../_lib/auth.js";
import {requiresTelegramUploadConsent,uploadConsentStatus,openUploadConsent,pendingUploadConsent,acceptUploadConsent} from "../../_lib/telegram-upload-consent.js";
import {telegramLinkTransport} from "../telegram-account-link.js";
import {expectedFounderId} from "../../_lib/telegram-founder-pairing.js";
import {hashTelegramLinkToken,telegramBotLinkSql} from "../../_lib/telegram-account-link.js";
import {CATALOG} from "../../_lib/catalog.js";
import {telegramAlbumEnabled,privateBotSender,saveTelegramAlbumUpload,telegramAlbumStatus,changeTelegramAlbumPrivacy} from "../../_lib/telegram-album.js";
import {changeFreeAvailability} from "../../_lib/free-availability.js";
const GROUPS=[
 {id:"social",label:"Friendship & Social",items:["friends","activity","study","gaming"]},
 {id:"romance",label:"Dating & Romance",items:["casual","serious","private","marriage"]},
 {id:"adult",label:"Adult Connections",items:["fwb","noncommercial","sfmate"]},
 {id:"fitness",label:"Activities & Fitness",items:["jog","gym","travel","event"]},
 {id:"creators",label:"Creators & Networking",items:["creator"]}
];
function keyboard(rows){return {inline_keyboard:rows};}
function websiteDiscovery(env){
 const base=env.EMORVA_WEB_ORIGIN||"https://emorva.afrinethub.com.ng";
 try{
  const url=new URL(base);
  if(url.protocol!=="https:"||url.username||url.password)return null;
  return new URL("/app?view=discover",url.origin).href;
 }catch{return null;}
}
function searchButton(env){
 if(env.WEBSITE_CONNECTIONS_ENABLED!=="true")return undefined;
 const url=websiteDiscovery(env);
 return url?keyboard([[{text:"Find connections on Emorva",url}]]):undefined;
}
function btn(text,callback_data){return {text,callback_data};}
async function telegram(env,method,body){
 const res=await fetch("https://api.telegram.org/bot"+env.TELEGRAM_BOT_TOKEN+"/"+method,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});
 if(!res.ok)console.error(JSON.stringify({event:"telegram_error",method,status:res.status}));
 return res.ok;
}
async function send(env,chatId,text,replyMarkup,protect=false){
 return telegram(env,"sendMessage",{chat_id:chatId,text,reply_markup:replyMarkup,disable_web_page_preview:true,...(protect?{protect_content:true}:{})});
}
function menu(env){
 const url=env.MINI_APP_URL||"https://emorva.afrinethub.com.ng/app";
 if(!/^https:\/\/[^\s]+$/.test(url))throw Error("Invalid Mini App URL");
 return keyboard([[{text:"Open Emorva Mini App",web_app:{url}}],...GROUPS.map(group=>[btn(group.label,"group:"+group.id)]),[btn("‹ Main menu","guide")]]);
}
function websiteSigninMenu(env,referral){
 const configured=env.EMORVA_WEB_ORIGIN||"https://emorva.afrinethub.com.ng";
 const base=new URL(configured);
 if(base.protocol!=="https:"||base.username||base.password)throw Error("Invalid website origin");
 const url=new URL("/app?entry=telegram-signin&view=profile",base.origin);
 if(referral)url.searchParams.set("join",referral);
 return keyboard([[{text:"Open Emorva and sign in",web_app:{url:url.href}}],[btn("More options","guide")]]);
}
function infoFor(id){
 const item=CATALOG.find(x=>x.id===id);
 return item||null;
}
async function handleCallback(env,callback){
 const chatId=callback.message?.chat?.id;
 if(!chatId||callback.message?.chat?.type!=="private"||callback.from?.id!==chatId||callback.from?.is_bot)return;
 await telegram(env,"answerCallbackQuery",{callback_query_id:callback.id});
 const data=callback.data||"";
 if(data==="member-guide:stop")await recordHistoricalGuideStop(env,String(chatId));
 if(/^member-guide:(choose|resume|match|crown|vote|remind|stop)$/.test(data)){
  const m=await memberGuideAction(env,{...callback.message,from:callback.from},data.slice('member-guide:'.length),{eventKey:'c:'+callback.id});
  if(m)await send(env,chatId,m.text,m.reply_markup,true);return;
 }
 if(data==="community-check"){await offerCommunity(env,{chat:callback.message.chat,from:callback.from,message_id:callback.message.message_id},true);return;}
 const agree=/^album-agree:([a-f0-9-]{36})$/.exec(data);
 if(agree&&telegramAlbumEnabled(env)&&requiresTelegramUploadConsent(env)){
  const sender=String(chatId);
  if(!(await pendingUploadConsent(env,sender,agree[1])))return;
  const result=await fetch("https://api.telegram.org/bot"+env.TELEGRAM_BOT_TOKEN+"/sendMessage",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({chat_id:chatId,text:"Thanks. Send your photos or videos now. Anything you sent before tapping Agree was not added. Your files stay private until you choose to share them."}),signal:AbortSignal.timeout(8000)});
  const ready=(await result.json().catch(()=>null));
  if(!result.ok||ready?.ok!==true||ready.result?.chat?.type!=="private"||ready.result.chat.id!==chatId||!Number.isSafeInteger(ready.result?.message_id))throw Error("Album agreement receipt could not be confirmed.");
  await acceptUploadConsent(env,sender,agree[1],ready.result.message_id);
  return;
 }
 if(data==="back"){await send(env,chatId,"What kind of connection would you like to explore?",menu(env));return;}
 if(data==="guide"||data==="about"){const m=await memberGuideInstalled(env)?privateGuideChoice:guide();await send(env,chatId,m.text,m.reply_markup);return;}
 if(data.startsWith("group:")){
  const group=GROUPS.find(x=>x.id===data.slice(6));
  if(!group)return;
  const options=group.items.map(id=>{
    const x=infoFor(id);return [btn(x.label,"intent:"+id)];
  });
  options.push([btn("‹ Back to categories","back")]);
  await send(env,chatId,group.label+"\n\nChoose an intention to learn more:",keyboard(options));return;
 }
 if(data.startsWith("intent:")){
  const intent=infoFor(data.slice(7));
  if(!intent)return;
  const appUrl="https://emorva.afrinethub.com.ng/app?intent="+encodeURIComponent(intent.id);
  await send(env,chatId,intent.label+(intent.description?"\n"+intent.description:"")+"\n\nOpen Emorva to explore this category. Both people decide whether to connect. No payment is due now.",keyboard([[{text:"View in Emorva",web_app:{url:appUrl}}],[btn("Other connections","back"),btn("Main menu","guide")]]));return;
 }
}
const albumHelp="Your Telegram album can hold 5 photos and 5 videos. Send ordinary photos or short videos of yourself, with no private details. Telegram stores the files; Emorva stores file references. They are private until you use /sharealbum.\n\nSending or accepting interest does not send any files. Your selected files can be delivered only after both members agree and the website connection fee is settled. Only eligible, verified members who opted into Telegram updates can receive it. Use /privatealbum to stop future sharing or /clearalbum to remove the album from Emorva. Copies already sent in Telegram cannot be recalled. Open Settings on the website to receive Telegram updates.";
const albumReplies={
 saved:"Saved privately to your Telegram album. Use /album to check it, or /sharealbum to allow sharing your current files with connection partners.",
 duplicate:"That file is already in your Telegram album.",
 unavailable:"Link your Telegram account and finish age verification on Emorva before adding album media.",
 unsupported:"Send an original photo up to 8 MB or a video up to 20 MB and 30 seconds. Forwarded messages and documents aren't accepted.",
 not_saved:"This file wasn't added. The album holds up to 5 photos and 5 videos. Use /album to check or /clearalbum to start over."
};

async function askAlbumAgreement(env,chatId){
 const nonce=await openUploadConsent(env,String(chatId));
 if(!nonce)return send(env,chatId,"Link Telegram and complete your Emorva age check before uploading.");
 return send(env,chatId,"Before you upload: Emorva will save a reference to each photo or video in your private album. Nothing is shared unless you agree to share it with someone you show interest in. Tap Agree, then send your media.",keyboard([[btn("Agree","album-agree:"+nonce)]]));
}

async function offerCommunity(env,message,manual=false){
 try{const invite=await telegramCommunityInvite(env,message,{manual});if(invite)await send(env,message.chat.id,invite.text,invite.keyboard);}catch{console.error(JSON.stringify({event:"telegram_community_check_unavailable"}));}
}
async function handleAlbum(env,message,text){
 if(!telegramAlbumEnabled(env)||!privateBotSender(message))return false;
 const chatId=message.chat.id;
 if(message.photo||message.video||message.document||message.animation||message.video_note){
  const status=await saveTelegramAlbumUpload(env,message);
  if(status==="needs_agreement"){await askAlbumAgreement(env,chatId);return true;}
  await send(env,chatId,status==="resend"?"That file was sent before you agreed. Please send it again now.":albumReplies[status]);
  if(status==="saved")await offerCommunity(env,message);
  return true;
 }
 const command=/^\/(album|sharealbum|privatealbum|clearalbum)(?:@EmorvaBot)?$/i.exec(text)?.[1]?.toLowerCase()||(/^\/start(?:@EmorvaBot)?\s+album$/i.test(text)?"album":"");
 if(command==="album"){
  if(requiresTelegramUploadConsent(env)&&(await uploadConsentStatus(env,String(chatId)))!=="accepted"){await askAlbumAgreement(env,chatId);return true;}
  const status=await telegramAlbumStatus(env,message);
  const counts=status?"Saved: "+status.saved+" · Enabled for sharing: "+status.shared+".\n\n":"Link your Emorva account to manage your album.\n\n";
  await send(env,chatId,counts+(requiresTelegramUploadConsent(env)?albumHelp.replace("Sending or accepting interest does not send any files. Your selected files can be delivered only after both members agree and the website connection fee is settled.","When you show interest or return interest, Emorva asks for your permission before sharing your selected intro files. Contact details require a separate agreement and confirmed payment."):albumHelp));
  return true;
 }
 const action={sharealbum:"share",privatealbum:"private",clearalbum:"clear"}[command];
 if(!action)return false;
 const changed=await changeTelegramAlbumPrivacy(env,message,action);
 const status=await telegramAlbumStatus(env,message);
 await send(env,chatId,!changed?"No change made. Check your current settings with /album."
  :action==="share"?(status?.shared?"Sharing enabled for "+status.shared+(requiresTelegramUploadConsent(env)?" current file(s) for future introductions you explicitly agree to share. New uploads stay private.":" current file(s) after payment for future website connections you request or accept. New uploads stay private."):"There are no photos or videos to share yet.")
  :action==="clear"?"Removed your album files from Emorva. Messages already delivered through Telegram cannot be recalled."
  :"Sharing is off. Your album stays private; previously delivered Telegram messages cannot be recalled.");
 return true;
}

async function handleAccountLink(env,message,text){
 const token=/^\/start(?:@EmorvaBot)?\s+(link_[A-Za-z0-9_-]{43})$/i.exec(text)?.[1];
 if(!token)return null;
 const sender=privateBotSender(message);
 if(!sender||message.forward_origin||message.forward_date||message.via_bot||message.sender_chat)return true;
 const launch=telegramLinkTransport(env);
 let reserved=false;
 if(launch?.mode==="bot"&&sender!==expectedFounderId(env)){
  const tokenHash=await hashTelegramLinkToken(token);
  const permit=await env.DB.prepare(telegramBotLinkSql.reserve).bind(sender,tokenHash).run();
  reserved=permit.meta?.changes===1;
  // A genuine private sender may already own a different member record.
  // Never transfer that identity or grant privileges automatically. Provide
  // the actual reason only when the submitted invitation is still valid.
  if(!reserved){
   const conflict=await env.DB.prepare(`SELECT EXISTS(SELECT 1 FROM members WHERE telegram_user_id=?1) AS alreadyLinked,
    EXISTS(SELECT 1 FROM staged_telegram_account_links WHERE token_hash=?2 AND expires_at>unixepoch() AND approved_at IS NULL) AS fresh`).bind(sender,tokenHash).first();
   if(conflict?.fresh&&conflict?.alreadyLinked)return send(env,message.chat.id,"This Telegram account is already linked to another Emorva account. No account was changed. Contact @EmorvaSupport for help linking the correct account securely.");
  }
 }
 // Both messages stay in the member's bot DM. Never echo the secret or any
 // email/member information, and never put the secret in a Mini App URL.
 return reserved?send(env,message.chat.id,"Open Emorva to confirm this Telegram account. You’ll finish linking in the original browser tab.",
  keyboard([[{text:"Confirm Telegram account",web_app:{url:launch.miniApp.href}}]]))
  :send(env,message.chat.id,"This link is unavailable. Start a fresh Telegram link from Account in your Emorva browser tab. Need help? Contact @EmorvaSupport.");
}

export async function onRequestPost(ctx){
 const {request,env}=ctx;
 if(!env.TELEGRAM_BOT_TOKEN||!env.TELEGRAM_WEBHOOK_SECRET)return Response.json({error:"Bot not configured"},{status:503});
 const actual=request.headers.get("X-Telegram-Bot-Api-Secret-Token")||"";
 if(actual!==env.TELEGRAM_WEBHOOK_SECRET)return new Response("Forbidden",{status:403});
 let data;
 try{data=JSON.parse(new TextDecoder().decode(await boundedBody(request,200000)));}
 catch(error){return error instanceof ApiError?new Response("Too large",{status:error.status}):new Response("Invalid JSON",{status:400});}
 if(!data||typeof data!=="object"||Array.isArray(data))return new Response("Invalid JSON",{status:400});
 try{
  if(await (await import("../../_lib/community.js")).community(env,data))return new Response("OK");
  if(ctx.waitUntil)ctx.waitUntil(flushAgentFlyer(env).catch(()=>{}));
  if(data.chat_member){await handleChannelJoin(env,data);await handleAgentAssistantJoin(env,data);}
  else if(data.callback_query)await handleCallback(env,data.callback_query);
  else if(data.message?.chat?.type==="private"&&data.message.chat.id){
   const chatId=data.message.chat.id;const userText=typeof data.message.text==="string"?data.message.text.trim():"";
   const pair=/^\/start(?:@EmorvaBot)?\s+reviews_([a-f0-9]{48})$/.exec(userText);
   if(pair&&data.message.from?.id===chatId&&!data.message.from?.is_bot){
    if(await connectAlerts(env,pair[1],String(chatId)))dispatch(ctx);
    else await send(env,chatId,"This setup link has expired or was used. Open Age reviews in your dashboard to request a new link.",guide().reply_markup);
    return new Response("OK");
   }
   if(/^\/(?:stop|agent(?:@EmorvaBot)?\s+(?:stop|disconnect))(?:@EmorvaBot)?$/i.test(userText)&&privateBotSender(data.message)&&!data.message.forward_origin&&!data.message.forward_date&&!data.message.via_bot&&!data.message.sender_chat)await recordHistoricalGuideStop(env,String(chatId));
   if(await handleAgentAssistantMessage(env,data.message))return new Response("OK",{status:200});
   const link=await handleAccountLink(env,data.message,userText);
   if(link!==null)return new Response(link?"OK":"Temporary error",{status:link?200:503});
   if(/^\/community(?:@EmorvaBot)?$/i.test(userText)){await offerCommunity(env,data.message,true);return new Response("OK",{status:200});}
   if(await handleAlbum(env,data.message,userText))return new Response("OK",{status:200});
   const availabilityCommand=/^\/(available|pause|availability)(?:@EmorvaBot)?$/i.exec(userText)?.[1]?.toLowerCase();
   const startSignin=/^\/start(?:@EmorvaBot)?\s+(?:signin|join_([A-Za-z0-9_-]{3,59})|ref_([A-Za-z0-9_-]{3,60}))$/i.exec(userText);
   if(startSignin&&data.message.from?.id===chatId&&!data.message.from?.is_bot){
    const sent=await send(env,chatId,"Welcome to Emorva. Tap below to open the app. To return to your browser, choose Sign in on the website. We’ll show you a short one-time code.",websiteSigninMenu(env,startSignin[1]||startSignin[2]));
    if(!sent)return new Response("Temporary error",{status:503});
   }else if(/^\/search(?:@EmorvaBot)?$/i.test(userText)&&env.WEBSITE_CONNECTIONS_ENABLED==="true"&&data.message.from?.id===chatId){
    await send(env,chatId,"Open Emorva to search by location and connection type. You can search without making your profile available.",searchButton(env));
   }else if(availabilityCommand&&env.FREE_AVAILABILITY_ENABLED==="true"&&data.message.from?.id===chatId){
    const action=availabilityCommand==="available"?"start":availabilityCommand==="pause"?"pause":"status";
    const state=await changeFreeAvailability(env.DB,String(chatId),action);
    const message=state.eligible===false?"Verify your age and enable profile visibility first.":state.available
      ?(action==="start"?"Availability is on for 24 hours. No credits were charged. Use /pause to switch it off.":"Your availability is on. Use /pause to switch it off.")
      :"Availability is off. Use /available to switch it on without spending credits.";
    await send(env,chatId,message,searchButton(env));
   }else if(data.message.from?.id===chatId&&!data.message.from?.is_bot){
    const m=guide(userText),installed=await memberGuideInstalled(env);
    const input=userText.toLowerCase().trim().replace(/^\/start(?:@emorvabot)?\s+/,"").replace(/^\//,"").replace(/@emorvabot$/,"");
    const action=/^(?:join |enter )?(?:emorva )?crown$/.test(input)?'crown':/^(vote|voting|vote in crown)$/.test(input)?'vote':/^(match|matchmaking|dating|join matchmaking)$/.test(input)?'match':/^(continue|resume)$/.test(input)?'resume':input==='stop'?'stop':null;
    const personalized=installed?(action?await memberGuideAction(env,data.message,action,{eventKey:'m:'+data.message.message_id}):/^(start|menu|hi|hello)$/.test(input)?privateGuideChoice:null):null;
    if(installed&&action&&!personalized)return new Response("OK",{status:200});
    if(!await send(env,chatId,personalized?.text||m.text,personalized?.reply_markup||(installed?memberGuideMenu(m.reply_markup):m.reply_markup),!!personalized))return new Response("Temporary error",{status:503});
   }
  }
  return new Response("OK",{status:200});
 }catch{
  console.error(JSON.stringify({event:"telegram_webhook_failure"}));
  return new Response("Temporary error",{status:503});
 }
}
export async function onRequestGet(){return new Response("Method not allowed",{status:405,headers:{"Allow":"POST","cache-control":"no-store"}});}
