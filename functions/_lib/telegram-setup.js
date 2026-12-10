const origin="https://emorva.pages.dev";
const setupPath="/api/telegram/setup";
const webhook=origin+"/api/telegram/webhook";
const app=origin+"/app";
const reply=(status,body)=>Response.json(body,{status,headers:{"cache-control":"no-store"}});
const bytes=hex=>Uint8Array.from(hex.match(/../g),s=>Number.parseInt(s,16));
export async function telegramSetup(request,env,{now=()=>Math.floor(Date.now()/1000),transport=(url,options)=>globalThis.fetch(url,options)}={}){
 const url=new URL(request.url),t=now(),expiry=Number(env.TELEGRAM_SETUP_EXPIRES_AT);
 if(request.method!=="POST"||url.origin!==origin||url.pathname!==setupPath||url.search||
    !/^[a-f0-9]{64}$/.test(env.TELEGRAM_SETUP_PUBLIC_KEY||"")||
    !Number.isSafeInteger(expiry)||expiry<t||expiry>t+1800)return reply(404,{error:"Not found."});
 const ts=request.headers.get("x-emorva-operator-time")||"";
 const sig=request.headers.get("x-emorva-operator-proof")||"";
 const configured=(env.TELEGRAM_SETUP_BOT_USERNAME||"").toLowerCase();
 const expected=(request.headers.get("x-emorva-operator-bot")||configured).toLowerCase();
 const discover=expected===":discover";
 if(!configured||(configured!==":discover"&&configured!==expected))return reply(403,{error:"Operator target is not authorised."});
 if((!discover&&!/^[a-z0-9_]{5,32}$/.test(expected))||!/^\d{10}$/.test(ts)||Math.abs(Number(ts)-t)>45||
    !/^[a-f0-9]{128}$/.test(sig))return reply(403,{error:"Operator proof required."});
 try{
  const key=await crypto.subtle.importKey("raw",bytes(env.TELEGRAM_SETUP_PUBLIC_KEY),{name:"Ed25519"},false,["verify"]);
  const msg=["emorva-telegram-setup-v1","POST",origin+setupPath,expected,ts].join("\n");
  if(!await crypto.subtle.verify("Ed25519",key,bytes(sig),new TextEncoder().encode(msg)))return reply(403,{error:"Invalid operator proof."});
 }catch{return reply(403,{error:"Invalid operator proof."});}
 const token=env.TELEGRAM_BOT_TOKEN||"",secret=env.TELEGRAM_WEBHOOK_SECRET||"";
 if(!/^[0-9]{5,20}:[A-Za-z0-9_-]{25,100}$/.test(token)||!/^[A-Za-z0-9_-]{32,256}$/.test(secret))
  return reply(503,{error:"Production bot bindings are not ready."});
 let step=null,providerStatus=null;
 async function api(method,body={}){
  step=method;
  providerStatus=null;
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),12000);
  let r;
  try{
   r=await transport("https://api.telegram.org/bot"+token+"/"+method,{
    method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body),
    redirect:"manual",signal:controller.signal});
  }finally{clearTimeout(timeout);}
  providerStatus=r.status;
  if(!r.ok)throw new Error(method);
  const d=await r.json();if(d?.ok!==true)throw new Error(method);return d.result;
 }
 try {
  const me=await api("getMe");
  if(discover){
   if(!me?.is_bot||!/^[a-z0-9_]{5,32}$/i.test(me.username||""))throw new Error("getMe");
   return reply(200,{identified:true,username:me.username});
  }
  if(!me?.is_bot||String(me.username||"").toLowerCase()!==expected)return reply(409,{error:"Token does not match the specified public bot username."});
  const before=await api("getWebhookInfo");
  if(typeof before?.url!=="string")throw new Error("getWebhookInfo");
  if(before.url&&before.url!==webhook)return reply(409,{error:"Bot already has a different webhook. No settings were changed."});
  await api("setWebhook",{url:webhook,secret_token:secret,allowed_updates:["message","callback_query"],drop_pending_updates:false});
  await api("setChatMenuButton",{menu_button:{type:"web_app",text:"Open Emorva",web_app:{url:app}}});
  const [info,menu]=await Promise.all([api("getWebhookInfo"),api("getChatMenuButton")]);
  const menuMatches=menu?.type==="web_app"&&menu.text==="Open Emorva"&&menu.web_app?.url===app;
  const verified=info?.url===webhook&&menuMatches;
  return reply(verified?200:502,{verified,username:me.username,webhook:info?.url===webhook,
   pending:Number.isSafeInteger(info?.pending_update_count)?info.pending_update_count:null,menu:menuMatches});
 }catch(e){
  const message=String(e?.message||"");
  const cause=/illegal invocation|incorrect this/i.test(message)?"invocation":e?.name==="TimeoutError"||e?.name==="AbortError"?"timeout":/network|connection|dns|resolve|socket/i.test(message)?"network":/fetch failed|fetch error/i.test(message)?"fetch":providerStatus===null?"transport":"provider";
  return reply(502,{error:"Telegram did not confirm the setup. Retry to verify current settings.",step,providerStatus,cause});
 }
}
