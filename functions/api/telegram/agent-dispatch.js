import {flushAgentFlyer,checkAgentFlyer} from "../../_lib/telegram-agent-assistant.js";
// Only the dedicated main-branch delivery job may wake the private queue.
// The caller supplies no destination, message or agent data.
const issuer="https://token.actions.githubusercontent.com";
const audience="emorva-agent-flyer";
const decode=s=>Uint8Array.from(atob(s.replaceAll("-","+").replaceAll("_","/")),x=>x.charCodeAt(0));
const json=s=>JSON.parse(new TextDecoder().decode(decode(s)));
export async function onRequestPost({request,env}){
 let stage="origin";const deny=()=>new Response(stage,{status:403});
 try{
  if(new URL(request.url).hostname!=="emorva.afrinethub.com.ng"||Date.now()>=1799362800000)return deny();
  stage="proof";const auth=request.headers.get("x-emorva-identity")||"";
  if(!auth.startsWith("Bearer ")||auth.length>8192)return deny();
  const parts=auth.slice(7).split(".");
  if(parts.length!==3)return deny();
  const [h,p,s]=parts,header=json(h),claims=json(p),now=Date.now()/1000;
  stage="claims";if(header.alg!=="RS256"||claims.iss!==issuer||claims.aud!==audience||
    claims.repository!=="SMT-cmd/emorva"||claims.ref!=="refs/heads/main"||
    claims.event_name!=="push"||claims.workflow_ref!=="SMT-cmd/emorva/.github/workflows/agent-dispatch.yml@refs/heads/main"||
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
 await flushAgentFlyer(env);
 await checkAgentFlyer(env);
 return new Response(null,{status:204});
}
