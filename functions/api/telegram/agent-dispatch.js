import {flushAgentFlyer} from "../../_lib/telegram-agent-assistant.js";
// Only the dedicated main-branch delivery job may wake the private queue.
// The caller supplies no destination, message or agent data.
const issuer="https://token.actions.githubusercontent.com";
const audience="https://emorva.afrinethub.com.ng/api/telegram/agent-dispatch";
const decode=s=>Uint8Array.from(atob(s.replaceAll("-","+").replaceAll("_","/")),x=>x.charCodeAt(0));
const json=s=>JSON.parse(new TextDecoder().decode(decode(s)));
export async function onRequestPost({request,env}){
 const deny=()=>new Response(null,{status:403});
 try{
  if(request.url!==audience||Date.now()>=1799362800000)return deny();
  const auth=request.headers.get("authorization")||"";
  if(!auth.startsWith("Bearer ")||auth.length>8192)return deny();
  const parts=auth.slice(7).split(".");
  if(parts.length!==3)return deny();
  const [h,p,s]=parts,header=json(h),claims=json(p),now=Date.now()/1000;
  if(header.alg!=="RS256"||claims.iss!==issuer||claims.aud!==audience||
    claims.repository!=="SMT-cmd/emorva"||claims.ref!=="refs/heads/main"||
    claims.event_name!=="push"||claims.workflow_ref!=="SMT-cmd/emorva/.github/workflows/agent-dispatch.yml@refs/heads/main"||
    !(claims.exp>now&&claims.nbf<=now&&claims.iat>now-600))return deny();
  const jwks=await fetch(issuer+"/.well-known/jwks",{redirect:"error"}).then(r=>r.json());
  const jwk=jwks.keys.find(k=>k.kid===header.kid&&k.kty==="RSA");
  if(!jwk)return deny();
  const key=await crypto.subtle.importKey("jwk",jwk,{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["verify"]);
  if(!await crypto.subtle.verify("RSASSA-PKCS1-v1_5",key,decode(s),new TextEncoder().encode(h+"."+p)))return deny();
 }catch{return deny()}
 await flushAgentFlyer(env);
 return new Response(null,{status:204});
}
