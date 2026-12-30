// Cloudflare D1 is private to the server. Only publicKey() is exposed by the API.
export async function withSigner(env){
 if(env.BROWSER_PUSH_KEY)return env;
 const row=await env.DB.prepare("SELECT signing_key FROM browser_alert_signer WHERE singleton=1").first();
 return row?.signing_key?{DB:env.DB,BROWSER_PUSH_KEY:row.signing_key}:null;
}
// An empty push keeps names, messages and account identifiers off the lock screen.
const encode=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
const part=data=>encode(new TextEncoder().encode(JSON.stringify(data)));
export function validEndpoint(value){
 if(typeof value!=="string"||value.length>2048)return false;
 try{
  const u=new URL(value);
  if(u.protocol!=="https:"||u.port||u.username||u.password||u.hash||u.href!==value||u.pathname.length<10)return false;
  return (u.hostname==="fcm.googleapis.com"&&/^\/wp\/|^\/fcm\/send\//.test(u.pathname))||
   (u.hostname==="updates.push.services.mozilla.com"&&u.pathname.startsWith("/wpush/"))||
   (u.hostname==="web.push.apple.com"&&u.pathname.startsWith("/"))||
   (u.hostname.endsWith(".notify.windows.com")&&u.pathname.startsWith("/w/"));
 }catch{return false}
}
export function publicKey(env){
 const {x,y}=JSON.parse(env.BROWSER_PUSH_KEY);
 const decode=s=>Uint8Array.from(atob(s.replaceAll("-","+").replaceAll("_","/")),c=>c.charCodeAt(0));
 return encode([4,...decode(x),...decode(y)]);
}
export async function sendAlert(env,id,endpoint){
 if(!validEndpoint(endpoint))return false;
 const head=part({typ:"JWT",alg:"ES256"});
 const claims=part({aud:new URL(endpoint).origin,exp:Math.floor(Date.now()/1000)+3600,sub:"https://emorva.afrinethub.com.ng/safety"});
 const key=await crypto.subtle.importKey("jwk",JSON.parse(env.BROWSER_PUSH_KEY),{name:"ECDSA",namedCurve:"P-256"},false,["sign"]);
 const token=head+"."+claims;
 const signature=await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},key,new TextEncoder().encode(token));
 const res=await fetch(endpoint,{method:"POST",redirect:"error",signal:AbortSignal.timeout(4000),headers:{
  TTL:"900",Urgency:"normal",Authorization:"vapid t="+token+"."+encode(signature)+", k="+publicKey(env)
 }});
 if(res.status===404||res.status===410)await env.DB.prepare("DELETE FROM browser_alerts WHERE endpoint=? AND member_id=?").bind(endpoint,id).run();
 return res.ok;
}
export async function alertDevices(env,id,gate,args){
 if(!env.DB)return false;
 const {results}=await env.DB.prepare("SELECT b.endpoint FROM browser_alerts b JOIN members m ON m.id=b.member_id WHERE m.id=? AND m.status='active' AND m.adult_assurance_status='passed'"+gate+" ORDER BY b.created DESC LIMIT 5").bind(id,...args).all();
 if(!results?.length)return false;
 const signer=await withSigner(env);
 if(!signer)return false;
 const outcomes=await Promise.allSettled(results.map(row=>sendAlert(signer,id,row.endpoint)));
 return outcomes.some(x=>x.status==="fulfilled"&&x.value);
}
