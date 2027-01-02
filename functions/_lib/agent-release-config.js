// Cloudflare Workers Free limits the total number of environment bindings.
// Store only these non-secret feature gates in one validated JSON binding.
// Explicit per-feature settings override the bundle; malformed input is disabled.
const names=new Set([
 "EMORVA_AGENT_NETWORK_ENABLED","EMORVA_AGENT_NETWORK_SCHEMA",
 "EMORVA_AGENT_ROSTER_SCHEMA","EMORVA_AGENT_ROSTER_ENABLED",
 "AGENT_SIGNUP_PROVENANCE_SCHEMA","AGENT_SIGNUP_PROVENANCE",
 "AGENT_PUBLIC_SLUG_SCHEMA","AGENT_PUBLIC_PAGES","AGENT_RECRUITMENT_CLEARANCES",
 "EMORVA_DIRECT_PRICE_SELECTION_SCHEMA","EMORVA_DIRECT_PRICE_SELECTION_ENABLED",
 "EMORVA_AGENT_PAYOUT_RECRUITER_SCHEMA","EMORVA_AGENT_PAYOUT_PROVISIONING",
 "EMORVA_PAYSTACK_INTRO_MANUAL_SCHEMA","EMORVA_PAYSTACK_INTRO_MANUAL_COLLECTION",
 "EMORVA_PAYSTACK_INTRO_MANUAL_OWNER_APPROVAL","EMORVA_PAYSTACK_INTRO_MANUAL_PROVIDER_APPROVAL",
 "EMORVA_COMMUNITY_MEMBERSHIP_SCHEMA","EMORVA_COMMUNITY_TELEGRAM_URL",
 "EMORVA_TELEGRAM_AGENT_ASSISTANT_SCHEMA","EMORVA_TELEGRAM_AGENT_ASSISTANT"
]);
export function agentReleaseEnv(env,key){
 if(!env||!names.has(key))return undefined;
 if(env[key]!==undefined)return typeof env[key]==="string"?env[key]:undefined;
 const raw=env.EMORVA_AGENT_RELEASE_CONFIG;
 if(typeof raw!=="string"||raw.length>2048)return undefined;
 try{
  const config=JSON.parse(raw);
  if(!config||Array.isArray(config)||typeof config!=="object"||Object.keys(config).some(k=>!names.has(k)||typeof config[k]!=="string"))return undefined;
  return Object.hasOwn(config,key)?config[key]:undefined;
 }catch{return undefined;}
}
