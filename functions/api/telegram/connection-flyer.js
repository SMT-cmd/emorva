import {welcomeTelegram,welcomeChannel} from "../../_lib/telegram-channel-welcome.js";
const issuer="https://token.actions.githubusercontent.com";
const audience="emorva-connection-flyer";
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
    claims.event_name!=="push"||claims.workflow_ref!=="SMT-cmd/emorva/.github/workflows/connection-flyer.yml@refs/heads/main"||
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
 if(member?.status!=='administrator'||!member.can_post_messages)return deny();
 const source=await db.prepare("SELECT message_id FROM staged_telegram_flyer_posts WHERE key='general'").first();
 if(source?.message_id!==7)return deny();
 const key="connection-20261229";
 const claim=await db.prepare("INSERT OR IGNORE INTO emorva_channel_flyer_reposts(post_key,source_id,attempted_ms) VALUES(?,?,?)").bind(key,source.message_id,Date.now()).run();
 if(claim.meta.changes!==1)return new Response("Already attempted",{status:409});
 const caption=`💜 <b>FIND YOUR KIND OF CONNECTION.</b>
Relationships, friends with benefits, fuckmates and even more connection types. Discover like-minded adults, at your pace and with mutual consent.

<a href="https://emorva.afrinethub.com.ng/app">Create your free account</a>

<a href="https://t.me/Emorva">Invite your friends to our community</a>
🔞 18+ only.`;
 const sent=await api('copyMessage',{chat_id:chat.id,from_chat_id:chat.id,message_id:source.message_id,caption,parse_mode:'HTML'});
 if(!Number.isSafeInteger(sent?.message_id)||sent.message_id<=source.message_id)return new Response("Unconfirmed",{status:502});
 await db.prepare("UPDATE emorva_channel_flyer_reposts SET message_id=? WHERE post_key=?").bind(sent.message_id,key).run();
 return Response.json({confirmed:sent.message_id});
}
