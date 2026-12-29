import {channelGuide,onboardingUpdate} from "../../_lib/telegram-guide.js";
import {welcomeTelegram,welcomeChannel} from "../../_lib/telegram-channel-welcome.js";
const issuer="https://token.actions.githubusercontent.com";
const audience="emorva-guide-refresh";
const decode=s=>Uint8Array.from(atob(s.replaceAll("-","+").replaceAll("_","/")),x=>x.charCodeAt(0));
const json=s=>JSON.parse(new TextDecoder().decode(decode(s)));
export async function onRequestPost({request,env}){
 let stage="origin";const deny=()=>new Response(stage,{status:403});
 try{
  if(new URL(request.url).hostname!=="emorva.afrinethub.com.ng"||Date.now()>=1798671600000)return deny();
  stage="proof";const auth=request.headers.get("x-emorva-identity")||"";
  if(!auth.startsWith("Bearer ")||auth.length>8192)return deny();
  const parts=auth.slice(7).split(".");
  if(parts.length!==3)return deny();
  const [h,p,s]=parts,header=json(h),claims=json(p),now=Date.now()/1000;
  stage="claims";if(header.alg!=="RS256"||claims.iss!==issuer||claims.aud!==audience||
    claims.repository!=="SMT-cmd/emorva"||claims.ref!=="refs/heads/main"||
    claims.event_name!=="push"||claims.workflow_ref!=="SMT-cmd/emorva/.github/workflows/guide-refresh.yml@refs/heads/main"||
    !(claims.exp>now&&claims.nbf<=now+30&&claims.iat>now-600&&claims.iat<=now+30&&String(claims.repository_id)==="1452402152"))return deny();
  stage="provider";
  const discovery=await fetch(issuer+"/.well-known/openid-configuration").then(r=>r.json());
  if(discovery.issuer!==issuer||new URL(discovery.jwks_uri).origin!==issuer)return deny();
  stage="keys";
  const jwks=await fetch(discovery.jwks_uri).then(r=>r.json());
  const jwk=jwks.keys.find(k=>k.kid===header.kid&&k.kty==="RSA");
  if(!jwk)return deny();
  stage='signature';const key=await crypto.subtle.importKey("jwk",jwk,{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["verify"]);
  if(!await crypto.subtle.verify("RSASSA-PKCS1-v1_5",key,decode(s),new TextEncoder().encode(h+"."+p)))return deny();
 }catch{return deny()}

 const db=env.DB;
 const api=(method,body)=>welcomeTelegram(env,method,body);
 const state=await db.prepare("SELECT chat_id,enabled,pinned,initial_message_id FROM staged_telegram_channel_welcome WHERE key='main'").first();
 if(state?.enabled!==1||state.pinned!==1||state.initial_message_id!==3)return deny();
 const me=await api('getMe'),chat=await api('getChat',{chat_id:welcomeChannel});
 if(!me?.is_bot||me.username?.toLowerCase()!=='emorvabot'||chat?.type!=='channel'||chat.username?.toLowerCase()!=='emorva'||String(chat.id)!==state.chat_id)return deny();
 const member=await api('getChatMember',{chat_id:chat.id,user_id:me.id});
 if(member?.status!=='administrator'||!member.can_edit_messages)return deny();
 const guide=await db.prepare("SELECT message_id FROM staged_telegram_engagement_posts WHERE key='guide' AND confirmed_ms IS NOT NULL").first();
 const update=await db.prepare("SELECT message_id FROM staged_telegram_onboarding_concise_edit WHERE key='edit-onboarding-concise-v1' AND confirmed_ms IS NOT NULL").first();
 if(guide?.message_id!==10||update?.message_id!==16)return deny();
 const confirmed=[];
 for(const [message_id,text] of [[3,channelGuide],[10,channelGuide.replace('Welcome to Emorva · 18+','Your Emorva guide · 18+')],[16,onboardingUpdate]]){
  const result=await api('editMessageText',{chat_id:chat.id,message_id,text,parse_mode:'HTML',disable_web_page_preview:true});
  if(result?.chat?.id!==chat.id||result.message_id!==message_id||!result.text?.includes("Our review team")||/founder/i.test(result.text))return new Response("Edit not confirmed",{status:502});
  confirmed.push(message_id);
 }
 return Response.json({confirmed});
}
